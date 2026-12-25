package core

import (
	"context"
	"database/sql"
	"os"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// MediaMeta 保存本地或远程图像/视频/音频提取的展示宽高与时长（ms）。
type MediaMeta struct {
	Width      int
	Height     int
	DurationMs int64
}

const (
	mediaMetaBackfillConcurrency = 4
	mediaMetaArtworkPassLimit    = 8
	mediaMetaArtworkBudget       = 3 * time.Second
)

// BackfillMissingMediaMeta 并行补全存量缺失的展示字段，并在同一轮为缺少封面的远程音频
// 尝试抓取内嵌封面；写库后通过 library:changed（Origin: sync）通知前端无感刷新。
func (s *Library) BackfillMissingMediaMeta(ctx context.Context) {
	if s == nil || s.db == nil {
		return
	}
	sources, err := s.sources.ListAllSources(ctx, s.db.SqlDB())
	if err != nil || len(sources) == 0 {
		return
	}

	type target struct {
		source      storage.SourceModel
		kind        storage.ResourceKind
		fields      MetaFields
		artworkOnly bool
	}
	var targets []target
	indexed := make(map[string]struct{}, len(sources))
	for _, src := range sources {
		if !src.Available || src.Location == "" {
			continue
		}
		kind := ResourceKindForSource(src)
		if !MediaMetaBackfillEligibleForSource(kind, src.Location, sourceContentType(src)) {
			continue
		}
		fields := ExpectedMetaFieldsForSource(src, kind)
		if fields == 0 {
			continue
		}
		current := MediaMeta{Width: src.Width, Height: src.Height, DurationMs: src.DurationMs}
		if !MetaComplete(kind, current) && s.claimMediaMetaAttempt(src.ID) {
			targets = append(targets, target{source: src, kind: kind, fields: fields})
			indexed[src.ID] = struct{}{}
		}
	}

	// 远程音频封面补全：只处理已可用且尚未落盘的 Source；每轮有界，失败不重复。
	if s.ingest.artworkSink != nil {
		limit := mediaMetaArtworkPassLimit
		for _, src := range sources {
			if limit <= 0 {
				break
			}
			if src.Type != storage.SourceTypeURL || !src.Available || src.Location == "" {
				continue
			}
			if _, done := indexed[src.ID]; done {
				continue
			}
			if ResourceKindForSource(src) != storage.ResourceKindAudio {
				continue
			}
			if !MediaMetaBackfillEligibleForSource(storage.ResourceKindAudio, src.Location, sourceContentType(src)) {
				continue
			}
			if s.ingest.artworkSink.HasURLArtwork(src.ID, src.Location) {
				continue
			}
			if !s.claimURLArtworkAttempt(src.ID) {
				continue
			}
			targets = append(targets, target{
				source:      src,
				kind:        storage.ResourceKindAudio,
				fields:      MetaDuration,
				artworkOnly: true,
			})
			limit--
		}
	}
	if len(targets) == 0 {
		return
	}

	type probedResult struct {
		resourceID string
		sourceID   string
		sourceType storage.SourceType
		location   string
		meta       MediaMeta
		artwork    []byte
	}
	results := make(chan probedResult, len(targets))
	artworkChanged := make(chan probedResult, len(targets))

	workers := min(mediaMetaBackfillConcurrency, len(targets))
	jobs := make(chan target)
	var wg sync.WaitGroup
	wg.Add(workers)
	for range workers {
		go func() {
			defer wg.Done()
			for item := range jobs {
				if ctx.Err() != nil {
					return
				}
				budget := 8 * time.Second
				if item.artworkOnly {
					budget = mediaMetaArtworkBudget
				}
				probeCtx, cancel := context.WithTimeout(ctx, budget)

				switch item.source.Type {
				case storage.SourceTypeFile:
					if info, err := os.Stat(item.source.Location); err == nil && IsCloudPlaceholder(info) {
						cancel()
						continue
					}
					if s.ingest.mediaProber != nil {
						if probe, ok := s.ingest.mediaProber.ProbeFileMediaMeta(probeCtx, item.source.Location, item.kind); ok {
							meta := filterMediaMeta(probe.Meta, item.fields)
							if mediaMetaAdds(item.fields, MediaMeta{
								Width:      item.source.Width,
								Height:     item.source.Height,
								DurationMs: item.source.DurationMs,
							}, meta) {
								results <- probedResult{
									resourceID: item.source.ResourceID,
									sourceID:   item.source.ID,
									sourceType: item.source.Type,
									location:   item.source.Location,
									meta:       meta,
								}
							}
						}
					}
				case storage.SourceTypeURL:
					fetcher := s.safeFetcher
					if fetcher != nil {
						urlMeta, _, _ := fetcher.FetchURL(probeCtx, item.source.Location)
						if urlMeta != nil {
							if !item.artworkOnly {
								meta := filterMediaMeta(MediaMeta{
									Width:      urlMeta.MediaWidth,
									Height:     urlMeta.MediaHeight,
									DurationMs: urlMeta.DurationMs,
								}, item.fields)
								if mediaMetaAdds(item.fields, MediaMeta{
									Width:      item.source.Width,
									Height:     item.source.Height,
									DurationMs: item.source.DurationMs,
								}, meta) {
									results <- probedResult{
										resourceID: item.source.ResourceID,
										sourceID:   item.source.ID,
										sourceType: item.source.Type,
										location:   item.source.Location,
										meta:       meta,
									}
								}
							}
							if item.kind == storage.ResourceKindAudio && len(urlMeta.Artwork) > 0 {
								// 封面延后到提交阶段校验源未发生更换后再落盘，避免并发更换时写脏旧封面。
								artworkChanged <- probedResult{
									resourceID: item.source.ResourceID,
									sourceID:   item.source.ID,
									sourceType: item.source.Type,
									location:   item.source.Location,
									artwork:    urlMeta.Artwork,
								}
							}
						}
					}
				}
				cancel()
			}
		}()
	}

dispatchLoop:
	for _, item := range targets {
		select {
		case <-ctx.Done():
			break dispatchLoop
		case jobs <- item:
		}
	}
	close(jobs)
	wg.Wait()
	close(results)
	close(artworkChanged)

	var collected []probedResult
	for r := range results {
		collected = append(collected, r)
	}
	var artworkResults []probedResult
	for r := range artworkChanged {
		artworkResults = append(artworkResults, r)
	}
	if (len(collected) == 0 && len(artworkResults) == 0) || ctx.Err() != nil {
		return
	}

	// 先批量核对库内当前 Source 未被并发更换或清空，再落盘远程封面（消除 N+1）。
	var savedArtwork []probedResult
	if len(artworkResults) > 0 {
		artIDs := make([]string, len(artworkResults))
		for i, item := range artworkResults {
			artIDs[i] = item.sourceID
		}
		currentByID, _ := s.sources.GetByIDs(ctx, s.db.SqlDB(), artIDs)
		for _, item := range artworkResults {
			cur, ok := currentByID[item.sourceID]
			if !ok || cur.Location == "" || cur.Location != item.location || cur.Type != item.sourceType {
				continue
			}
			if s.saveURLArtwork(cur, item.artwork) {
				savedArtwork = append(savedArtwork, item)
			}
		}
	}
	if len(collected) == 0 && len(savedArtwork) == 0 {
		return
	}

	now := time.Now().UnixMilli()
	updatedResourceIDs := make([]string, 0, len(collected)+len(savedArtwork))
	if err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		checkIDs := make([]string, 0, len(collected)+len(savedArtwork))
		for _, item := range collected {
			checkIDs = append(checkIDs, item.sourceID)
		}
		for _, item := range savedArtwork {
			checkIDs = append(checkIDs, item.sourceID)
		}
		currentByID, err := s.sources.GetByIDs(ctx, tx, checkIDs)
		if err != nil {
			return err
		}
		for _, item := range collected {
			cur, ok := currentByID[item.sourceID]
			if !ok || cur.Location == "" || cur.Location != item.location || cur.Type != item.sourceType {
				continue
			}
			if err := s.sources.UpsertMediaMeta(ctx, tx, item.sourceID, item.meta.Width, item.meta.Height, item.meta.DurationMs, now); err != nil {
				return err
			}
			updatedResourceIDs = append(updatedResourceIDs, item.resourceID)
		}
		for _, item := range savedArtwork {
			cur, ok := currentByID[item.sourceID]
			if !ok || cur.Location == "" || cur.Location != item.location || cur.Type != item.sourceType {
				continue
			}
			if err := s.sources.TouchUpdatedAt(ctx, tx, item.sourceID, now); err != nil {
				return err
			}
			updatedResourceIDs = append(updatedResourceIDs, item.resourceID)
		}
		return nil
	}); err != nil {
		return
	}

	if len(updatedResourceIDs) > 0 {
		s.notifyLibraryChanged(LibraryChangeEvent{
			Scope:       LibraryChangeScopeResources,
			ResourceIDs: dedupStrings(updatedResourceIDs),
			Origin:      MutationOriginSync,
		})
	}
}

// saveURLArtwork 保存远程封面并返回是否实际写入。
func (s *Library) saveURLArtwork(src storage.SourceModel, artwork []byte) bool {
	return saveArtworkIfMissing(s.ingest.artworkSink, src.ID, src.Location, artwork)
}
