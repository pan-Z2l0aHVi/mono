package core

import (
	"context"
	"database/sql"
	"sync"
	"time"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// MediaMeta 保存本地或远程图像/视频提取的展示宽高与时长（ms）。
type MediaMeta struct {
	Width      int
	Height     int
	DurationMs int64
}

// MediaMetaProber 是 core 面向媒体头/原生提取的窄接口，由 library.NewRuntime 注入。
type MediaMetaProber interface {
	ProbeFileMediaMeta(ctx context.Context, path string, isVideo bool) (MediaMeta, bool)
}

const mediaMetaBackfillConcurrency = 4

// BackfillMissingMediaMeta 并行补全存量缺失宽高元数据的可用图像与视频 Source，
// 写库后通过 library:changed（Origin: sync）通知前端无感刷新，不阻塞 UI。
func (s *Library) BackfillMissingMediaMeta(ctx context.Context) {
	if s == nil || s.db == nil {
		return
	}
	sources, err := s.sources.ListAllSources(ctx, s.db.SqlDB())
	if err != nil || len(sources) == 0 {
		return
	}

	type target struct {
		source storage.SourceModel
		kind   storage.ResourceKind
	}
	var targets []target
	for _, src := range sources {
		if !src.Available || (src.Width > 0 && src.Height > 0) {
			continue
		}
		kind := ResourceKindForSource(src)
		if kind != storage.ResourceKindImage && kind != storage.ResourceKindVideo {
			continue
		}
		targets = append(targets, target{source: src, kind: kind})
	}
	if len(targets) == 0 {
		return
	}

	type probedResult struct {
		resourceID string
		sourceID   string
		meta       MediaMeta
	}

	workers := min(mediaMetaBackfillConcurrency, len(targets))
	jobs := make(chan target)
	results := make(chan probedResult, len(targets))

	var wg sync.WaitGroup
	wg.Add(workers)
	for range workers {
		go func() {
			defer wg.Done()
			for item := range jobs {
				if ctx.Err() != nil {
					return
				}
				switch item.source.Type {
				case storage.SourceTypeFile:
					if s.ingest.mediaProber == nil {
						continue
					}
					if meta, ok := s.ingest.mediaProber.ProbeFileMediaMeta(ctx, item.source.Location, item.kind == storage.ResourceKindVideo); ok && meta.Width > 0 && meta.Height > 0 {
						results <- probedResult{
							resourceID: item.source.ResourceID,
							sourceID:   item.source.ID,
							meta:       meta,
						}
					}
				case storage.SourceTypeURL:
					fetcher := s.safeFetcher
					if fetcher == nil {
						continue
					}
					fetchCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
					urlMeta, _, _ := fetcher.FetchURL(fetchCtx, item.source.Location)
					cancel()
					if urlMeta != nil && urlMeta.MediaWidth > 0 && urlMeta.MediaHeight > 0 {
						results <- probedResult{
							resourceID: item.source.ResourceID,
							sourceID:   item.source.ID,
							meta: MediaMeta{
								Width:      urlMeta.MediaWidth,
								Height:     urlMeta.MediaHeight,
								DurationMs: urlMeta.DurationMs,
							},
						}
					}
				}
			}
		}()
	}

dispatchLoop:
	for _, t := range targets {
		select {
		case <-ctx.Done():
			break dispatchLoop
		case jobs <- t:
		}
	}
	close(jobs)
	wg.Wait()
	close(results)

	var collected []probedResult
	for r := range results {
		collected = append(collected, r)
	}
	if len(collected) == 0 || ctx.Err() != nil {
		return
	}

	now := time.Now().UnixMilli()
	seenRes := make(map[string]struct{}, len(collected))
	updatedResourceIDs := make([]string, 0, len(collected))
	if err := s.db.WithTx(ctx, func(tx *sql.Tx) error {
		for _, item := range collected {
			if err := s.sources.UpsertMediaMeta(ctx, tx, item.sourceID, item.meta.Width, item.meta.Height, item.meta.DurationMs, now); err != nil {
				return err
			}
			if _, ok := seenRes[item.resourceID]; !ok {
				seenRes[item.resourceID] = struct{}{}
				updatedResourceIDs = append(updatedResourceIDs, item.resourceID)
			}
		}
		return nil
	}); err != nil {
		return
	}

	if len(updatedResourceIDs) > 0 {
		s.notifyLibraryChanged(LibraryChangeEvent{
			Scope:       LibraryChangeScopeResources,
			ResourceIDs: updatedResourceIDs,
			Origin:      MutationOriginSync,
		})
	}
}
