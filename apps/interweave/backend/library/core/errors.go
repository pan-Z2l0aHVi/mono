package core

import (
	"errors"
	"fmt"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
)

// 领域错误哨兵：其文案即前端可见文案，由外观层透传，不额外映射。
var (
	// 目标 Resource 不存在。
	ErrResourceNotFound = errors.New("resource not found")
	// 目标 Source 不存在。
	ErrSourceNotFound = errors.New("source not found")
	// 首选切换目标不属于该 Resource。
	ErrSourceNotFoundOnResource = errors.New("source not found on resource")
	// 目标 Tag 不存在。
	ErrTagNotFound = errors.New("tag not found")
	// 目标 Tagging 归属不存在。
	ErrTaggingNotFound = errors.New("tagging not found on resource")
	// Resource 必须保留至少一个入口。
	ErrCannotRemoveOnlySource = errors.New("cannot remove the only source of a resource; delete the resource instead")
	// 仅 URL 入口支持 URL 展示信息刷新。
	ErrOnlyURLSourceRefreshable = errors.New("only URL sources can be refreshed")
	// 仅文件入口支持按原路径刷新可用性。
	ErrOnlyFileSourceRefreshable = errors.New("only file sources can be refreshed")
	// 打开时探测无法判定：网络不可达、超时或 DNS 失败，库内可用性保持原值。
	ErrURLProbeInconclusive = errors.New("暂时无法检测（网络不可达），已保留原状态")
	// Resource 标题不能为空。
	ErrResourceTitleEmpty = errors.New("resource title cannot be empty")
	// 全量标签替换与增量标签增删参数互斥或存在交集。
	ErrConflictingTagParams = errors.New("conflicting tag parameters")
	// 锁外探测期间目标 Source 的位置或类型发生了并发变更。
	ErrSourceLocationDrifted = errors.New("source location changed during refresh")
)

// LocationConflictError 表示归一化位置已存在于库内某个资源，携带已有 resourceId 供调用方串联。
type LocationConflictError struct {
	ExistingResourceID string
	Location           string
}

func (e *LocationConflictError) Error() string {
	return fmt.Sprintf("location already exists on resource %s", e.ExistingResourceID)
}

// 把持久化层的 not-found 哨兵归一为核心层哨兵，隔离存储错误语义。
func mapNotFound(err error) error {
	switch {
	case errors.Is(err, storage.ErrResourceNotFound):
		return ErrResourceNotFound
	case errors.Is(err, storage.ErrSourceNotFound):
		return ErrSourceNotFound
	case errors.Is(err, storage.ErrTagNotFound):
		return ErrTagNotFound
	case errors.Is(err, storage.ErrTaggingNotFound):
		return ErrTaggingNotFound
	default:
		return err
	}
}

// TagInUseError 表示标签仍被资源引用且未传 force=true。
type TagInUseError struct {
	TagID         string
	ResourceCount int
}

func (e *TagInUseError) Error() string {
	return fmt.Sprintf("tag %s is still referenced by %d resource(s)", e.TagID, e.ResourceCount)
}

// TagNameConflictError 表示目标标签名已被另一个标签占用。
type TagNameConflictError struct {
	ExistingTagID string
	Name          string
}

func (e *TagNameConflictError) Error() string {
	return fmt.Sprintf("tag name %q already exists on tag %s", e.Name, e.ExistingTagID)
}
