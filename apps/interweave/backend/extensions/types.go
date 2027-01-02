// Package extensions 提供 Interweave 扩展中心的生命周期调度（Service）、
// 宿主通用能力门面（HostService）与只读扩展资产路由中间件（见 ADR-0020）。
package extensions

import (
	"context"
	"errors"
)

// EventName 是扩展中心推送给前端的统一事件名。
const EventName = "extensions:event"

// CustomEventName 是扩展子进程通过 host.events.emit 广播给前端的独立自定义事件名。
const CustomEventName = "extensions:custom-event"

// AssetRoutePrefix 是只读扩展前端资产的 HTTP 路由前缀。
const AssetRoutePrefix = "/extensions-assets/"

// MaxTextFileBytes 与前端 TEXT_PREVIEW_BYTE_LIMIT（512 KiB）保持一致：
// 超限文件直接拒读，避免截断后写回损坏原文件。
const MaxTextFileBytes = 512 * 1024

// Source 表示扩展的安装来源，由宿主按加载位置自动判定。
type Source string

const (
	SourceBuiltin    Source = "builtin"
	SourceThirdParty Source = "third-party"
)

// Connectivity 表示扩展运行时的联网特征。
type Connectivity string

const (
	ConnectivityOffline Connectivity = "offline"
	ConnectivityOnline  Connectivity = "online"
)

// PreviewSlotConfig 描述扩展在 preview 槽位的入口与支持的文件后缀。
type PreviewSlotConfig struct {
	Entry          string   `json:"entry"`
	FileExtensions []string `json:"fileExtensions"`
}

// SettingsSlotConfig 描述扩展在 settings 槽位的入口与宿主设置分区。
type SettingsSlotConfig struct {
	Entry   string `json:"entry"`
	Section string `json:"section"`
}

// FrontendSlots 描述扩展声明的前端接入槽位集合。
type FrontendSlots struct {
	Preview  *PreviewSlotConfig  `json:"preview,omitempty"`
	Settings *SettingsSlotConfig `json:"settings,omitempty"`
}

// BackendConfig 预留给自带独立后端进程的扩展。
type BackendConfig struct {
	Entry string `json:"entry"`
}

// ManifestLocale 描述单个语种下的扩展清单本地化文案，由扩展自行提供。
type ManifestLocale struct {
	Name        string `json:"name"`
	Summary     string `json:"summary,omitempty"`
	Description string `json:"description"`
}

// Manifest 是扩展根目录 manifest.json 的强类型表示。
type Manifest struct {
	SchemaVersion int                       `json:"schemaVersion"`
	ID            string                    `json:"id"`
	Version       string                    `json:"version"`
	Locales       map[string]ManifestLocale `json:"locales"`
	Logo          string                    `json:"logo,omitempty"`
	Connectivity  Connectivity              `json:"connectivity"`
	Frontend      *FrontendSlots            `json:"frontend,omitempty"`
	Backend       *BackendConfig            `json:"backend,omitempty"`
}

// ExtensionState 是暴露给前端的单个扩展完整运行态。
// 两态模型下已安装即启用（Installed == Enabled）。
type ExtensionState struct {
	Manifest  Manifest `json:"manifest"`
	Source    Source   `json:"source"`
	Installed bool     `json:"installed"`
	Enabled   bool     `json:"enabled"`
	SizeBytes int64    `json:"sizeBytes,omitempty"`
}

// ExtensionEvent 是通过 extensions:event 推送给前端的统一事件载荷。
type ExtensionEvent struct {
	Action   string `json:"action"`
	Revision uint64 `json:"revision"`
	Payload  any    `json:"payload"`
}

// ExtensionCustomEvent 是通过 extensions:custom-event 推送给前端的扩展自定义事件载荷。
type ExtensionCustomEvent struct {
	ExtensionID string `json:"extensionId"`
	Event       string `json:"event"`
	Payload     any    `json:"payload"`
}

// InstallProgressPayload 描述内置扩展从 R2 或 GitHub Releases 下载时的进度事件载荷。
type InstallProgressPayload struct {
	ID         string `json:"id"`
	Downloaded int64  `json:"downloaded"`
	Total      int64  `json:"total"`
	Percent    int    `json:"percent"`
	Phase      string `json:"phase,omitempty"`
}

// ExtensionUpdateInfo 描述单个已安装内置扩展的更新检查结果。
type ExtensionUpdateInfo struct {
	ID             string `json:"id"`
	CurrentVersion string `json:"currentVersion"`
	LatestVersion  string `json:"latestVersion"`
	HasUpdate      bool   `json:"hasUpdate"`
	SizeBytes      int64  `json:"sizeBytes,omitempty"`
	ReleaseURL     string `json:"releaseUrl,omitempty"`
	Source         string `json:"source,omitempty"`
}

// UpdateExtensionResult 是 Service.UpdateBuiltin 的结构化返回结果。
type UpdateExtensionResult struct {
	Extension       ExtensionState `json:"extension"`
	Updated         bool           `json:"updated"`
	PreviousVersion string         `json:"previousVersion"`
}

// ImportStatus 表示扩展包导入的结果状态。
type ImportStatus string

const (
	ImportStatusImported ImportStatus = "imported"
	ImportStatusConflict ImportStatus = "conflict"
)

// ImportPackageResult 是 Service.ImportPackage 的结构化返回结果。
type ImportPackageResult struct {
	Status      ImportStatus    `json:"status"`
	Extension   *ExtensionState `json:"extension,omitempty"`
	Existing    *ExtensionState `json:"existing,omitempty"`
	Incoming    *Manifest       `json:"incoming,omitempty"`
	Overwritten bool            `json:"overwritten,omitempty"`
}

// ResourceTextDocument 是 HostService.ReadResourceText 的返回结构。
type ResourceTextDocument struct {
	ResourceID string `json:"resourceId"`
	SourceID   string `json:"sourceId"`
	Content    string `json:"content"`
	Revision   string `json:"revision"`
	LineEnding string `json:"lineEnding"`
	HasBOM     bool   `json:"hasBOM"`
	SizeBytes  int64  `json:"sizeBytes"`
	ReadOnly   bool   `json:"readOnly,omitempty"`
}

// WriteResourceTextInput 是 HostService.WriteResourceText 的入参结构。
type WriteResourceTextInput struct {
	ResourceID string `json:"resourceId"`
	SourceID   string `json:"sourceId,omitempty"`
	Content    string `json:"content"`
	Revision   string `json:"revision"`
	LineEnding string `json:"lineEnding,omitempty"`
	HasBOM     bool   `json:"hasBOM,omitempty"`
}

// WriteResourceTextResult 是 HostService.WriteResourceText 的返回结构。
type WriteResourceTextResult struct {
	Revision  string `json:"revision"`
	SizeBytes int64  `json:"sizeBytes"`
}

// ResourceFileResolver 由 main.go 注入，用于按资源 ID（与可选来源 ID）解析已登记的本地文件路径。
// 通过窄接口与 library/core 协作，避免 extensions 直接耦合 library/storage SQLite。
type ResourceFileResolver interface {
	ResolveLocalFile(ctx context.Context, resourceID string, sourceID string) (resolvedSourceID string, localPath string, err error)
}

var (
	ErrInvalidExtensionID       = errors.New("invalid extension id")
	ErrExtensionNotFound        = errors.New("extension not found")
	ErrExtensionNotInstalled    = errors.New("EXTENSION_NOT_INSTALLED: extension is not installed")
	ErrExtensionDisabled        = errors.New("extension is disabled")
	ErrBackendNotFound          = errors.New("extension backend is not configured")
	ErrResourceNotFound         = errors.New("resource not found")
	ErrResourceUnavailable      = errors.New("resource local file is unavailable")
	ErrInvalidFileType          = errors.New("target is not a regular local file")
	ErrFileTooLarge             = errors.New("file exceeds 512KB text editing limit")
	ErrInvalidUTF8              = errors.New("file is not valid UTF-8 plain text")
	ErrRevisionConflict         = errors.New("EXTENSION_REVISION_CONFLICT: file revision conflict")
	ErrReadOnlyFile             = errors.New("EXTENSION_READ_ONLY_FILE: file is read-only")
	ErrPathTraversal            = errors.New("invalid extension asset path")
	ErrInvalidZipPackage        = errors.New("EXTENSION_IMPORT_INVALID_ZIP: invalid zip extension package")
	ErrPackageTooLarge          = errors.New("EXTENSION_IMPORT_TOO_LARGE: extension package exceeds size or entry limit")
	ErrInvalidManifest          = errors.New("EXTENSION_IMPORT_INVALID_MANIFEST: invalid extension manifest")
	ErrBuiltinExtensionConflict = errors.New("EXTENSION_IMPORT_BUILTIN_CONFLICT: cannot overwrite builtin extension")
	ErrMissingExtensionAsset    = errors.New("EXTENSION_IMPORT_MISSING_ASSET: declared extension asset is missing")
	ErrDisallowedEntry          = errors.New("EXTENSION_IMPORT_DISALLOWED_ENTRY: disallowed extension entry")
	ErrImportTargetMismatch     = errors.New("EXTENSION_IMPORT_TARGET_MISMATCH: extension package id changed before overwrite")
	ErrNotBuiltinExtension      = errors.New("EXTENSION_INSTALL_NOT_BUILTIN: extension is not a builtin extension")
	ErrInstallInProgress        = errors.New("EXTENSION_INSTALL_IN_PROGRESS: extension installation is already in progress")
	ErrReleaseNotFound          = errors.New("EXTENSION_INSTALL_RELEASE_NOT_FOUND: no published release found for extension")
	ErrReleaseAssetNotFound     = errors.New("EXTENSION_INSTALL_ASSET_NOT_FOUND: no compatible zip asset found in release")
	ErrReleaseRateLimited       = errors.New("EXTENSION_INSTALL_RATE_LIMITED: github api rate limit exceeded")
	ErrReleaseChecksumMismatch  = errors.New("EXTENSION_INSTALL_CHECKSUM_MISMATCH: downloaded package checksum mismatch")
	ErrReleaseNetwork           = errors.New("EXTENSION_INSTALL_NETWORK_ERROR: failed to download extension release")
)
