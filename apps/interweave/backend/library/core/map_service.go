package core

import (
	"context"
	"database/sql"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// GetTagGraph 在单个 SQLite 只读事务内读取纯语义标签共现网络，保证快照一致。
// 零 2D 几何耦合，供桌面 UI 布局引擎与未来 MCP Server 直接调用。
func (s *Library) GetTagGraph(ctx context.Context) (*TagGraph, error) {
	result := &TagGraph{
		TagNodes: make([]TagAggregate, 0),
		TagEdges: make([]TagEdge, 0),
	}

	err := s.db.WithReadTx(ctx, func(tx *sql.Tx) error {
		totalResources, err := s.resources.Count(ctx, tx)
		if err != nil {
			return err
		}

		unconnected, err := s.mapQueries.CountUnconnected(ctx, tx)
		if err != nil {
			return err
		}

		nodes, err := s.mapQueries.TagNodes(ctx, tx)
		if err != nil {
			return err
		}

		edges, err := s.mapQueries.TagEdges(ctx, tx)
		if err != nil {
			return err
		}

		result.TotalResourceCount = totalResources
		result.UnconnectedCount = unconnected
		if nodes != nil {
			result.TagNodes = nodes
		}
		if edges != nil {
			result.TagEdges = edges
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// GetGlobalMap 兼容既有调用方，返回纯语义全局标签图谱。
func (s *Library) GetGlobalMap(ctx context.Context) (*GlobalMap, error) {
	return s.GetTagGraph(ctx)
}

// GetLocalMap 围绕单个主题返回全量资源与共现标签（兼容既有签名）。
func (s *Library) GetLocalMap(ctx context.Context, tagID string) (*LocalMap, error) {
	return s.GetLocalMapPage(ctx, tagID, 0, 0)
}

// GetLocalMapPage 围绕单个主题按确定性排序分页返回资源与共现标签；limit <= 0 返回全部。
func (s *Library) GetLocalMapPage(ctx context.Context, tagID string, limit, offset int) (*LocalMap, error) {
	if offset < 0 {
		offset = 0
	}
	result := &LocalMap{
		Resources:       make([]ResourceView, 0),
		CooccurringTags: make([]TagAggregate, 0),
	}

	err := s.db.WithReadTx(ctx, func(tx *sql.Tx) error {
		focused, err := s.tags.Get(ctx, tx, tagID)
		if err != nil {
			return mapNotFound(err)
		}

		total, err := s.mapQueries.CountResourcesByTag(ctx, tx, tagID)
		if err != nil {
			return err
		}

		resIDs, err := s.mapQueries.ResourceIDsByTagPage(ctx, tx, tagID, limit, offset)
		if err != nil {
			return err
		}

		resList, err := s.views.assembleByIDs(ctx, tx, resIDs)
		if err != nil {
			return err
		}

		cooccurringTags, err := s.mapQueries.CooccurringTags(ctx, tx, tagID)
		if err != nil {
			return err
		}

		result.FocusedTag = focused
		if resList != nil {
			result.Resources = resList
		}
		result.Total = total
		result.HasMore = limit > 0 && offset+len(result.Resources) < total
		if cooccurringTags != nil {
			result.CooccurringTags = cooccurringTags
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// GetBridgeResources 原子查询同时拥有 tagAID 与 tagBID 的桥接资源分页列表。
func (s *Library) GetBridgeResources(ctx context.Context, tagAID, tagBID string, limit, offset int) (*BridgeResources, error) {
	if offset < 0 {
		offset = 0
	}
	result := &BridgeResources{
		Resources: make([]ResourceView, 0),
	}

	err := s.db.WithReadTx(ctx, func(tx *sql.Tx) error {
		tagA, err := s.tags.Get(ctx, tx, tagAID)
		if err != nil {
			return mapNotFound(err)
		}
		tagB, err := s.tags.Get(ctx, tx, tagBID)
		if err != nil {
			return mapNotFound(err)
		}

		total, err := s.mapQueries.CountResourcesByTagPair(ctx, tx, tagAID, tagBID)
		if err != nil {
			return err
		}

		resIDs, err := s.mapQueries.ResourceIDsByTagPairPage(ctx, tx, tagAID, tagBID, limit, offset)
		if err != nil {
			return err
		}

		resList, err := s.views.assembleByIDs(ctx, tx, resIDs)
		if err != nil {
			return err
		}

		result.TagA = tagA
		result.TagB = tagB
		if resList != nil {
			result.Resources = resList
		}
		result.Total = total
		result.HasMore = limit > 0 && offset+len(result.Resources) < total
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// ListUnconnectedResources 原子查询没有任何标签归属的资源分页列表。
func (s *Library) ListUnconnectedResources(ctx context.Context, limit, offset int) (*UnconnectedResources, error) {
	if offset < 0 {
		offset = 0
	}
	result := &UnconnectedResources{
		Resources: make([]ResourceView, 0),
	}

	err := s.db.WithReadTx(ctx, func(tx *sql.Tx) error {
		total, err := s.mapQueries.CountUnconnected(ctx, tx)
		if err != nil {
			return err
		}

		resIDs, err := s.mapQueries.UnconnectedResourceIDsPage(ctx, tx, limit, offset)
		if err != nil {
			return err
		}

		resList, err := s.views.assembleByIDs(ctx, tx, resIDs)
		if err != nil {
			return err
		}

		if resList != nil {
			result.Resources = resList
		}
		result.Total = total
		result.HasMore = limit > 0 && offset+len(result.Resources) < total
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

// GetResourceTagTopology 在单个 SQLite 只读事务内一次性读取有资源标签、标签共现边
// 以及全量资源的轻量元数据与有序归属 tag_ids，避免跨事务快照撕裂。
// 零 2D 几何或星系视觉耦合，保持纯语义核心边界。
func (s *Library) GetResourceTagTopology(ctx context.Context) (*ResourceTagTopology, error) {
	result := &ResourceTagTopology{
		TagNodes:  make([]TagAggregate, 0),
		TagEdges:  make([]TagEdge, 0),
		Resources: make([]ResourceTopologyItem, 0),
	}

	err := s.db.WithReadTx(ctx, func(tx *sql.Tx) error {
		nodes, err := s.mapQueries.TagNodes(ctx, tx)
		if err != nil {
			return err
		}
		edges, err := s.mapQueries.TagEdges(ctx, tx)
		if err != nil {
			return err
		}
		rows, err := s.mapQueries.ResourceTopologyRows(ctx, tx)
		if err != nil {
			return err
		}
		taggingsByRes, err := s.mapQueries.AllTaggingsOrdered(ctx, tx)
		if err != nil {
			return err
		}

		if nodes != nil {
			result.TagNodes = nodes
		}
		if edges != nil {
			result.TagEdges = edges
		}

		items := make([]ResourceTopologyItem, 0, len(rows))
		for _, row := range rows {
			kind := storage.ResourceKindFile
			available := true
			if row.HasPreferredSource {
				kind = ResourceKindForSource(storage.SourceModel{
					ID:           row.PreferredSourceID,
					ResourceID:   row.ID,
					Type:         row.PreferredSourceType,
					Location:     row.PreferredLocation,
					MetadataJSON: row.PreferredMetadataJSON,
					Available:    row.Available,
				})
				available = row.Available
			}
			tagIDs := taggingsByRes[row.ID]
			if tagIDs == nil {
				tagIDs = []string{}
			}
			items = append(items, ResourceTopologyItem{
				ID:                  row.ID,
				Title:               row.Title,
				CreatedAt:           row.CreatedAt,
				Kind:                kind,
				PreferredSourceID:   row.PreferredSourceID,
				PreferredSourceType: row.PreferredSourceType,
				Available:           available,
				TagIDs:              tagIDs,
			})
		}
		result.Resources = items
		return nil
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}
