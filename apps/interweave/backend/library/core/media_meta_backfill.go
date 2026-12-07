package core

import (
	"context"
	"database/sql"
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
		if !src.Available {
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
			if src.Type != storage.SourceTypeURL || !src.Available {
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
		meta       MediaMeta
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
				probeCtx := ctx
				var cancel context.CancelFunc
				budget := 8 * time.Second
				if item.artworkOnly {
					budget = mediaMetaArtworkBudget
				}
				probeCtx, cancel = context.WithTimeout(ctx, budget)

				switch item.source.Type {
				case storage.SourceTypeFile:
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
										meta:       meta,
									}
								}
							}
							if item.kind == storage.ResourceKindAudio && len(urlMeta.Artwork) > 0 {
								// 封面在 worker 内直接落盘，不进入结果通道。
								if s.saveURLArtwork(probeCtx, item.source, urlMeta.Artwork) {
									artworkChanged <- probedResult{
										resourceID: item.source.ResourceID,
										sourceID:   item.source.ID,
									}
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

	now := time.Now().UnixMilli()
	updatedResourceIDs := make([]string, 0, len(collected)+len(artworkResults))
	if err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		for _, item := range collected {
			if err := s.sources.UpsertMediaMeta(ctx, tx, item.sourceID, item.meta.Width, item.meta.Height, item.meta.DurationMs, now); err != nil {
				return err
			}
		}
		for _, item := range artworkResults {
			if err := s.sources.TouchUpdatedAt(ctx, tx, item.sourceID, now); err != nil {
				return err
			}
		}
		for _, item := range append(collected, artworkResults...) {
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
func (s *Library) saveURLArtwork(ctx context.Context, src storage.SourceModel, artwork []byte) bool {
	if s.ingest.artworkSink == nil || len(artwork) == 0 {
		return false
	}
	if s.ingest.artworkSink.HasURLArtwork(src.ID, src.Location) {
		return false
	}
	return s.ingest.artworkSink.SaveURLArtwork(src.ID, src.Location, artwork)
}
