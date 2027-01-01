package main

import (
	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/extensions"
	libraryService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/service"
	menucontract "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/menu"
	nativeService "github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/native/service"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/settings"
)

// 事件名与载荷类型在此登记一次：绑定生成器据此产出 frontend/bindings/events
// 的常量与类型，前端订阅时引用生成物而不是重复字面量。
func init() {
	application.RegisterEvent[[]string](libraryService.FileDropEventName)
	application.RegisterEvent[[]string](libraryService.URLDropEventName)
	application.RegisterEvent[[]string](libraryService.PreviewRevokedEventName)
	application.RegisterEvent[libraryService.SourceAvailabilityEventDTO](libraryService.SourceAvailabilityEventName)
	application.RegisterEvent[libraryService.ResourceBatchProgressDTO](libraryService.ResourceBatchProgressEventName)
	application.RegisterEvent[libraryService.SyncBatchEventDTO](libraryService.SyncBatchAppliedEventName)
	application.RegisterEvent[libraryService.SyncFolderEventDTO](libraryService.SyncFolderChangedEventName)
	application.RegisterEvent[libraryService.RSSFeedEventDTO](libraryService.RSSFeedChangedEventName)
	application.RegisterEvent[libraryService.LibraryChangedEventDTO](libraryService.LibraryChangedEventName)
	application.RegisterEvent[libraryService.UIFilterCommandDTO](libraryService.UIFilterCommandEventName)
	application.RegisterEvent[nativeService.DownloadProgressEvent](nativeService.DownloadProgressEventName)
	application.RegisterEvent[menucontract.MenuCommand](menucontract.CommandEventName)
	application.RegisterEvent[[]menucontract.MenuItem](menucontract.TreeChangedEventName)
	application.RegisterEvent[settings.Snapshot](settings.SettingsChangedEventName)
	application.RegisterEvent[settings.MCPStatus](settings.MCPStatusChangedEventName)
	application.RegisterEvent[extensions.ExtensionEvent](extensions.EventName)
}
