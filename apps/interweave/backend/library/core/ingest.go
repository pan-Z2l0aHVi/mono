package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"path/filepath"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/id"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

// 单次纳入总时限见 apps/interweave/AGENTS.md「Source 可用性」；core 内唯一的 10 秒时钟，所有 URL 纳入路径经 probe 共享。
// var 仅为测试注入（缩短预算验证 probe 真正受它约束）；生产代码不得在运行期改写。
var ingestBudget = 10 * time.Second

// probeBudgetOnOpen 是「打开时探测」的独立预算：与纳入/手动刷新分开，前台交互不能等 10 秒。
// var 仅为测试注入；生产代码不得在运行期改写。
var probeBudgetOnOpen = 3 * time.Second

// ingestion 汇聚全部纳入路径共享的输入归一化、可用性探测与事务写入，
// 使“归一化 → 探测 → 事务写入”在 core 内只有一份实现。
type ingestion struct {
	db           *storage.DB
	fetcher      *remote.Fetcher
	fingerprints *FingerprintRecorder
	mediaProber  MediaMetaProber
	artworkSink  URLArtworkSink
	resources    storage.ResourceStore
	sources      storage.SourceStore
	tags         storage.TagStore
	taggings     storage.TaggingStore
}

// 保持纳入规则与持久化实现解耦。
func newIngestion(db *storage.DB, fetcher *remote.Fetcher) *ingestion {
	return &ingestion{db: db, fetcher: fetcher, fingerprints: newFingerprintRecorder(db)}
}

type probeOutcome struct {
	outcome      ProbeOutcome
	metadataJSON string
	defaultTitle string
	media        MediaMeta
	// artwork 是本次抓取到的远程内嵌封面原始字节；只对远程音频有效，不进入 metadata_json。
	artwork []byte
}

func (p probeOutcome) available() bool {
	return p.outcome == ProbeOutcomeAvailable
}

// normalizeInput 把用户输入归一化为稳定位置，错误文案与既有纳入路径一致。
// 归一化独立于 probe，使调用方能在存在性检查之后再开始探测而不重复归一化。
func (*ingestion) normalizeInput(input string, srcType storage.SourceType) (string, error) {
	switch srcType {
	case storage.SourceTypeFile:
		cleanPath, err := normalize.FilePath(input)
		if err != nil {
			return "", fmt.Errorf("invalid file path: %w", err)
		}
		return cleanPath, nil
	case storage.SourceTypeURL:
		normURL, err := normalize.URL(input)
		if err != nil {
			return "", fmt.Errorf("invalid URL: %w", err)
		}
		return normURL, nil
	default:
		return "", fmt.Errorf("unsupported source type: %s", srcType)
	}
}

// probe 在预算内判定入口可达性并整理展示上下文：文件只做轻量 stat，URL 做一次限时基础元数据抓取。
// fetcher 为 nil 时使用默认 ing.fetcher；budget <= 0 时使用 ingestBudget。
// 命中 remote.ErrSSRFBlocked 时显式返回错误；其余抓取失败只决定 available 取值。
// 位置必须是 normalizeInput 的产物。
func (ing *ingestion) probe(
	ctx context.Context,
	location string,
	srcType storage.SourceType,
	fetcher *remote.Fetcher,
	budget time.Duration,
) (probeOutcome, error) {
	switch srcType {
	case storage.SourceTypeFile:
		outcome := probeOutcome{defaultTitle: fileDefaultTitle(location)}
		// 目录/管道 stat 成功也不可服务，纳入时就判失效，与监听、媒体读取同一口径。
		if verdict, _ := ProbeFileServability(location); verdict == FileServable {
			outcome.outcome = ProbeOutcomeAvailable
			kind := ResourceKindForFile(location)
			fields := ExpectedFileMetaFields(kind, location)
			if fields != 0 && ing.mediaProber != nil {
				if probe, ok := ing.mediaProber.ProbeFileMediaMeta(ctx, location, kind); ok {
					outcome.media = filterMediaMeta(probe.Meta, fields)
				}
			}
		}
		if outcome.outcome == "" {
			outcome.outcome = ProbeOutcomeUnavailable
		}
		return outcome, nil
	case storage.SourceTypeURL:
		// 依 AGENTS.md「Resource 标题」：无可用页面标题时，默认标题在创建时由 hostname 一次性确定。
		defaultTitle := location
		if parsed, parseErr := url.Parse(location); parseErr == nil && parsed != nil && parsed.Hostname() != "" {
			defaultTitle = parsed.Hostname()
		}
		outcome := probeOutcome{defaultTitle: defaultTitle}
		if fetcher == nil {
			fetcher = ing.fetcher
		}
		if budget <= 0 {
			budget = ingestBudget
		}

		// 重定向链与元数据抓取共享同一预算。
		fetchCtx, cancel := context.WithTimeout(ctx, budget)
		defer cancel()

		meta, reachability, err := fetcher.FetchURL(fetchCtx, location)
		if errors.Is(err, remote.ErrSSRFBlocked) {
			return probeOutcome{}, err
		}
		if meta != nil {
			if meta.Title != "" {
				outcome.defaultTitle = meta.Title
			}
			kind := resourceKindForURLParts(location, meta.ContentType)
			expected := ExpectedMetaFields(kind)
			outcome.media = filterMediaMeta(MediaMeta{
				Width:      meta.MediaWidth,
				Height:     meta.MediaHeight,
				DurationMs: meta.DurationMs,
			}, expected)
			if kind == storage.ResourceKindAudio {
				outcome.artwork = meta.Artwork
			}
			if bytes, mErr := json.Marshal(meta); mErr == nil {
				outcome.metadataJSON = string(bytes)
			}
		}
		// 保留三态结论供 RefreshSource 区分网络层故障（Inconclusive，不误标失效）与明确死链（Unavailable）。
		// 首次纳入（ingestNewResource）持久化 available: boolean，无法判定时仍落库 false。
		outcome.outcome = probeOutcomeFrom(reachability)
		return outcome, nil
	default:
		return probeOutcome{}, nil
	}
}

// 依 AGENTS.md「Resource 标题」：文件入口以文件名作为默认标题，异常路径名回退到清理后的完整路径。
func fileDefaultTitle(cleanPath string) string {
	base := filepath.Base(cleanPath)
	if base == "" || base == "." || base == "/" {
		return cleanPath
	}
	return base
}

type ingestMode int

const (
	// 新建 Resource 并写入首个 Source：该 Source 依 AGENTS.md「首选 Source」自动成为首选，顺位从 0 开始。
	ingestNewResource ingestMode = iota
	// 为既有 Resource 追加 Source：顺位接续最大值，不改变用户已选定的首选。
	ingestAppendSource
	// 原位替换 Source 数据：保留添加顺位与首选角色（AGENTS.md「首选 Source」）。
	ingestReplaceSource
	// 仅更新 Source 的可用状态与展示元数据，不改变 location。
	ingestRefreshSource
)

// mediaMetaMode 决定一次写入如何合并探测到的展示字段。
type mediaMetaMode uint8

const (
	// mediaMetaMerge 用非零字段补齐/更新既有行（纳入、追加与回填）。
	mediaMetaMerge mediaMetaMode = iota
	// mediaMetaReplace 用一次成功探测的精确结果替换旧行（手动刷新）。
	mediaMetaReplace
	// mediaMetaFill 只在既有字段为 0 时写入（打开详情与前端回写）。
	mediaMetaFill
)

// ingestWrite 携带一次纳入事务的输入；身份、时间戳与顺位由 write 在事务内分配。
type ingestWrite struct {
	mode         ingestMode
	defaultTitle string // 仅 ingestNewResource 使用：首次纳入的默认标题（AGENTS.md「Resource 标题」）
	note         string // 仅 ingestNewResource 使用：可选初始备注
	resourceID   string // 仅 ingestAppendSource 使用：归属目标
	sourceID     string // ingestReplaceSource / ingestRefreshSource：原位目标
	srcType      storage.SourceType
	location     string
	probe        probeOutcome
	// mediaMetaMode 仅 ingestRefreshSource 使用；零值为 merge。
	mediaMetaMode mediaMetaMode
	// tagNames 仅 ingestNewResource 使用：随 Resource 一次建齐的初始标签名（原始输入，事务内归一化）。
	tagNames    []string
	beforeTx    func(tx *sql.Tx) error
	afterTx     func(tx *sql.Tx, now int64) error
	afterCommit func(result ingestResult)
}

// ingestResult 返回事务写入确定的稳定身份，供调用方回读视图。
type ingestResult struct {
	resourceID string
	sourceID   string
}

// write 是所有纳入路径共享的事务写入：在单一事务内分配身份与时间戳，并维持
// AGENTS.md「首选 Source」的“每个 Resource 至少有一个 Source，且恰有一个首选”不变量与「Resource 标题」的标题所有权。
func (ing *ingestion) write(ctx context.Context, w ingestWrite) (ingestResult, error) {
	now := time.Now().UnixMilli()
	result := ingestResult{resourceID: w.resourceID, sourceID: w.sourceID}

	err := ing.db.WithTx(ctx, func(tx *sql.Tx) error {
		if w.beforeTx != nil {
			if err := w.beforeTx(tx); err != nil {
				return err
			}
		}
		switch w.mode {
		case ingestNewResource:
			res := Resource{
				ID:        id.NewID(),
				Title:     w.defaultTitle,
				Note:      w.note,
				CreatedAt: now,
				UpdatedAt: now,
			}
			src := Source{
				ID:           id.NewID(),
				ResourceID:   res.ID,
				Type:         w.srcType,
				Location:     w.location,
				Available:    w.probe.available(),
				IsPreferred:  true,
				OrderIndex:   0,
				MetadataJSON: w.probe.metadataJSON,
				CreatedAt:    now,
				UpdatedAt:    now,
			}
			if err := ing.resources.Insert(ctx, tx, res); err != nil {
				return err
			}
			if err := ing.sources.Insert(ctx, tx, src); err != nil {
				return err
			}
			// 初始标签与 Resource 同事务建齐：任一名称非法则整体回滚，不留无标签的半成品。
			// 复用与单标签增删相同的归一化与 resolve-or-create 规则，保证同名标签全库收敛。
			stdNames, err := normalizeTagNames(w.tagNames)
			if err != nil {
				return err
			}
			for index, stdName := range stdNames {
				tag, err := resolveOrCreateTag(ctx, tx, ing.tags, stdName, now)
				if err != nil {
					return err
				}
				// 标签按归属时间排序展示，同一批建齐时时间戳必须严格递增，否则顺序不确定。
				if err := ing.taggings.Insert(ctx, tx, storage.TaggingModel{
					ResourceID: res.ID,
					TagID:      tag.ID,
					CreatedAt:  now + int64(index),
				}); err != nil {
					return err
				}
			}
			result.resourceID = res.ID
			result.sourceID = src.ID
			if err := writeMediaMeta(ctx, ing.sources, tx, src.ID, w.probe.media, mediaMetaMerge, now); err != nil {
				return err
			}
			return nil
		case ingestAppendSource:
			maxOrder, err := ing.sources.MaxOrder(ctx, tx, w.resourceID)
			if err != nil {
				return err
			}
			src := Source{
				ID:           id.NewID(),
				ResourceID:   w.resourceID,
				Type:         w.srcType,
				Location:     w.location,
				Available:    w.probe.available(),
				IsPreferred:  false,
				OrderIndex:   maxOrder + 1,
				MetadataJSON: w.probe.metadataJSON,
				CreatedAt:    now,
				UpdatedAt:    now,
			}
			if err := ing.sources.Insert(ctx, tx, src); err != nil {
				return err
			}
			result.sourceID = src.ID
			if err := writeMediaMeta(ctx, ing.sources, tx, src.ID, w.probe.media, mediaMetaMerge, now); err != nil {
				return err
			}
			if w.afterTx != nil {
				return w.afterTx(tx, now)
			}
			return nil
		case ingestReplaceSource:
			// Replace 不触碰 order_index 与 is_preferred，顺位与首选角色原样保留；先清除旧媒体尺寸避免跨文件残留。
			if err := mapNotFound(ing.sources.Replace(ctx, tx, w.sourceID, w.srcType, w.location, w.probe.available(), w.probe.metadataJSON, now)); err != nil {
				return err
			}
			if err := ing.sources.DeleteMediaMeta(ctx, tx, w.sourceID); err != nil {
				return err
			}
			if err := writeMediaMeta(ctx, ing.sources, tx, w.sourceID, w.probe.media, mediaMetaMerge, now); err != nil {
				return err
			}
			if w.afterTx != nil {
				return w.afterTx(tx, now)
			}
			return nil
		case ingestRefreshSource:
			if err := mapNotFound(ing.sources.UpdateAvailability(ctx, tx, w.sourceID, w.probe.available(), w.probe.metadataJSON, now)); err != nil {
				return err
			}
			if err := writeMediaMeta(ctx, ing.sources, tx, w.sourceID, w.probe.media, w.mediaMetaMode, now); err != nil {
				return err
			}
			return nil
		default:
			return fmt.Errorf("unknown ingest mode: %d", w.mode)
		}
	})
	if err != nil {
		return ingestResult{}, err
	}
	if w.afterCommit != nil {
		w.afterCommit(result)
	}
	if w.srcType == storage.SourceTypeFile && w.probe.available() && w.mode != ingestRefreshSource {
		ing.fingerprints.Record(result.sourceID, w.location)
	}
	ing.saveURLArtwork(ctx, result.sourceID, w.location, w.probe.artwork)
	return result, nil
}

// writeMediaMeta 按模式写入探测字段；没有任何期望字段时 merge/fill 由存储层短路为空操作，replace 保留旧值。
func writeMediaMeta(ctx context.Context, store storage.SourceStore, tx *sql.Tx, sourceID string, meta MediaMeta, mode mediaMetaMode, now int64) error {
	switch mode {
	case mediaMetaReplace:
		if meta.Width <= 0 && meta.Height <= 0 && meta.DurationMs <= 0 {
			return nil
		}
		return store.ReplaceMediaMeta(ctx, tx, sourceID, meta.Width, meta.Height, meta.DurationMs, now)
	case mediaMetaFill:
		return store.FillMediaMetaMissing(ctx, tx, sourceID, meta.Width, meta.Height, meta.DurationMs, now)
	default:
		// UpsertMediaMeta 对全零结果直接返回，不产生写入。
		return store.UpsertMediaMeta(ctx, tx, sourceID, meta.Width, meta.Height, meta.DurationMs, now)
	}
}

// saveURLArtwork 在事务提交后保存远程封面；落盘成功推进 updated_at，让缩略图版本查询可见。
func (ing *ingestion) saveURLArtwork(ctx context.Context, sourceID, location string, artwork []byte) bool {
	if !saveArtworkIfMissing(ing.artworkSink, sourceID, location, artwork) {
		return false
	}
	_ = ing.sources.TouchUpdatedAt(ctx, ing.db.SqlDB(), sourceID, time.Now().UnixMilli())
	return true
}
