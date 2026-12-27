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
	// 受保护标签（如 RSS 订阅绑定标签）不允许手动移除、删除、重命名或合并。
	ErrProtectedTag = errors.New("protected tag cannot be modified or removed")
	// 目标标签已被其他 RSS 订阅锁定使用。
	ErrRSSTagConflict = errors.New("tag is already locked by another RSS subscription")
	// 目标 RSS 订阅不存在。
	ErrRSSFeedNotFound = errors.New("rss feed not found")
	// 同一 Feed URL 已存在订阅。
	ErrRSSFeedExists = errors.New("rss feed already subscribed")
	// 无效的 RSS 订阅地址或参数。
	ErrRSSFeedInvalid = errors.New("invalid rss feed")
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
	// 本地文件不存在、为目录或不可读，拒绝用作替换/找回目标。
	ErrFileNotServable = errors.New("file does not exist or is not readable")
	// 当前资源已包含同一归一化位置，禁止同资源重复或自接管。
	ErrDuplicateSourceOnResource = errors.New("source location already exists on this resource")
	// 来源已被置空（无位置），不支持按原路径刷新或设为首选。
	ErrEmptySourceLocation = errors.New("source has no location")
)

// SourceLocationConflict 描述单条与目标位置冲突的存量 Source 及其所属资源信息。
type SourceLocationConflict struct {
	ResourceID    string
	ResourceTitle string
	SourceID      string
	Location      string
}

// LocationConflictError 表示归一化位置已存在于库内某个或多个资源，携带已有 resourceId 与完整冲突列表。
type LocationConflictError struct {
	ExistingResourceID string
	Location           string
	Conflicts          []SourceLocationConflict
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
	case errors.Is(err, storage.ErrRSSFeedNotFound):
		return ErrRSSFeedNotFound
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
