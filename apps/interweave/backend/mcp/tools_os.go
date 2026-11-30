package mcp

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/internal/normalize"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/core"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/library/storage"
	"github.com/pan-Z2l0aHVi/mono/apps/interweave/backend/remote"
)

// ErrOSActionConstraint 表示 OS 动作触发安全约束（如壁纸超限/非法格式）。
var ErrOSActionConstraint = errors.New("os action constraint violation")

// safeOpenExtensions 为 os_open_resource 的被动安全文件扩展名白名单：
// 仅放行静态光栅图像、音视频、无宏文档、纯文本与归档；
// 显式排除可执行文件、脚本、快捷方式、安装包以及可含脚本/宏的 .svg/.xml/.doc/.xls/.ppt/.rtf。
var safeOpenExtensions = map[string]bool{
	// 光栅图像
	".png": true, ".jpg": true, ".jpeg": true, ".gif": true, ".webp": true,
	".bmp": true, ".ico": true, ".avif": true, ".heic": true,
	".heif": true, ".tif": true, ".tiff": true,
	// 无宏文档与纯文本
	".pdf": true, ".txt": true, ".md": true, ".markdown": true,
	".csv": true, ".tsv": true, ".json": true, ".yaml": true, ".yml": true,
	".toml": true, ".ini": true, ".log": true, ".epub": true,
	".docx": true, ".xlsx": true, ".pptx": true,
	".odt": true, ".ods": true, ".odp": true, ".pages": true,
	".numbers": true, ".key": true,
	// 音频与视频
	".mp3": true, ".wav": true, ".flac": true, ".aac": true, ".ogg": true,
	".m4a": true, ".opus": true, ".mp4": true, ".mov": true, ".mkv": true,
	".webm": true, ".avi": true, ".m4v": true,
	// 归档
	".zip": true, ".tar": true, ".gz": true, ".tgz": true, ".7z": true, ".rar": true,
}

// urlCredentialsPattern 用于在错误文本与日志中剥离嵌入的 http(s)://user:pass@ 凭据。
var urlCredentialsPattern = regexp.MustCompile(`(?i)\b(https?://)([^/\s@]+)@`)

func registerOSTools(
	srv *mcpSDK.Server,
	lib LibraryReader,
	osExec OSExecutor,
	heavySem chan struct{},
	logf func(format string, args ...any),
) {
	if osExec == nil {
		return
	}

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "os_open_resource",
		Description: "Open a library resource's preferred (or specified) file or http/https URL source with the system default application. Enforces two-stage file validation and a passive safe-extension allowlist.",
		Annotations: makeAnnotations("Open Resource Externally", false, false, false, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in OSResourceInput) (*mcpSDK.CallToolResult, OSActionOutput, error) {
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		src, errRes := resolveResourceSource(callCtx, lib, in.ResourceID, in.SourceID, logf)
		if errRes != nil {
			return errRes, OSActionOutput{}, nil
		}

		target, errRes := validateOpenTarget(src)
		if errRes != nil {
			return errRes, OSActionOutput{}, nil
		}

		if err := osExec.OpenExternal(callCtx, target); err != nil {
			return mapOSExecutionError[OSActionOutput](err, logf)
		}
		return nil, OSActionOutput{
			ResourceID: strings.TrimSpace(in.ResourceID),
			SourceID:   src.ID,
			SourceType: string(src.Type),
			Location:   redactLocationIfURL(src.Location),
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "os_reveal_resource",
		Description: "Reveal a library resource's local file source in the system file manager (Finder / Explorer / file manager). Rejects URL sources with unsupported_source_kind.",
		Annotations: makeAnnotations("Reveal Resource in File Manager", false, false, true, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in OSResourceInput) (*mcpSDK.CallToolResult, OSActionOutput, error) {
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		src, errRes := resolveResourceSource(callCtx, lib, in.ResourceID, in.SourceID, logf)
		if errRes != nil {
			return errRes, OSActionOutput{}, nil
		}
		if src.Type != storage.SourceTypeFile {
			return toolErrorResult("unsupported_source_kind", "os_reveal_resource only supports local file sources", nil), OSActionOutput{}, nil
		}

		resolvedPath, errRes := validateOSFilePath(src.Location, false, false)
		if errRes != nil {
			return errRes, OSActionOutput{}, nil
		}

		if err := osExec.ShowInFileManager(callCtx, resolvedPath); err != nil {
			return mapOSExecutionError[OSActionOutput](err, logf)
		}
		return nil, OSActionOutput{
			ResourceID: strings.TrimSpace(in.ResourceID),
			SourceID:   src.ID,
			SourceType: string(src.Type),
			Location:   src.Location,
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "os_set_wallpaper",
		Description: "Set a library image resource (local file or http/https URL) as the desktop wallpaper. Enforces 32 MiB size cap, image header pixel-bomb check, SSRF-safe remote fetch, and 256 MiB LRU cache.",
		Annotations: makeAnnotations("Set Desktop Wallpaper", false, true, true, true),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in OSResourceInput) (*mcpSDK.CallToolResult, OSActionOutput, error) {
		resourceID := strings.TrimSpace(in.ResourceID)
		if resourceID == "" {
			return toolErrorResult("invalid_argument", "resourceId is required", nil), OSActionOutput{}, nil
		}
		release, ok := acquireHeavySem(heavySem)
		if !ok {
			return toolErrorResult("overloaded", "too many concurrent heavy operations; retry shortly", nil), OSActionOutput{}, nil
		}
		defer release()

		callCtx, cancel := context.WithTimeout(ctx, longToolCallTimeout)
		defer cancel()

		src, errRes := resolveResourceSource(callCtx, lib, resourceID, in.SourceID, logf)
		if errRes != nil {
			return errRes, OSActionOutput{}, nil
		}

		var (
			target   string
			isRemote bool
		)
		switch src.Type {
		case storage.SourceTypeFile:
			resolvedPath, vErr := validateOSFilePath(src.Location, true, false)
			if vErr != nil {
				return vErr, OSActionOutput{}, nil
			}
			target = resolvedPath
			isRemote = false
		case storage.SourceTypeURL:
			trimmedURL, err := validateHTTPURL(src.Location)
			if err != nil {
				return toolErrorResult("constraint_violation", err.Error(), nil), OSActionOutput{}, nil
			}
			target = trimmedURL
			isRemote = true
		default:
			return toolErrorResult("unsupported_source_kind", fmt.Sprintf("unsupported source type %q", src.Type), nil), OSActionOutput{}, nil
		}

		if err := osExec.SetWallpaper(callCtx, target, isRemote); err != nil {
			return mapOSExecutionError[OSActionOutput](err, logf)
		}
		return nil, OSActionOutput{
			ResourceID: resourceID,
			SourceID:   src.ID,
			SourceType: string(src.Type),
			Location:   redactLocationIfURL(src.Location),
		}, nil
	})

	mcpSDK.AddTool(srv, &mcpSDK.Tool{
		Name:        "os_get_default_app",
		Description: "Query the system default application display name for a library resource's preferred (or specified) source without launching any process.",
		Annotations: readOnlyAnnotations("Get Default Application"),
	}, func(ctx context.Context, _ *mcpSDK.CallToolRequest, in OSResourceInput) (*mcpSDK.CallToolResult, OSDefaultAppOutput, error) {
		callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
		defer cancel()

		src, errRes := resolveResourceSource(callCtx, lib, in.ResourceID, in.SourceID, logf)
		if errRes != nil {
			return errRes, OSDefaultAppOutput{}, nil
		}

		var target string
		switch src.Type {
		case storage.SourceTypeFile:
			resolvedPath, vErr := validateOSFilePath(src.Location, false, false)
			if vErr != nil {
				return vErr, OSDefaultAppOutput{}, nil
			}
			target = resolvedPath
		case storage.SourceTypeURL:
			trimmedURL, err := validateHTTPURL(src.Location)
			if err != nil {
				return toolErrorResult("constraint_violation", err.Error(), nil), OSDefaultAppOutput{}, nil
			}
			// 查默认浏览器无需携带 URL userinfo，先剥离避免下游错误文案泄露凭据。
			target = redactURLUserinfo(trimmedURL)
		default:
			return toolErrorResult("unsupported_source_kind", fmt.Sprintf("unsupported source type %q", src.Type), nil), OSDefaultAppOutput{}, nil
		}

		appName, err := osExec.DefaultOpenWith(callCtx, target)
		if err != nil {
			return mapOSExecutionError[OSDefaultAppOutput](err, logf)
		}
		return nil, OSDefaultAppOutput{
			AppName:    appName,
			SourceType: string(src.Type),
			Location:   redactLocationIfURL(src.Location),
		}, nil
	})
}

func resolveResourceSource(
	ctx context.Context,
	lib LibraryReader,
	rawResourceID string,
	rawSourceID string,
	logf func(format string, args ...any),
) (*core.Source, *mcpSDK.CallToolResult) {
	resourceID := strings.TrimSpace(rawResourceID)
	if resourceID == "" {
		return nil, toolErrorResult("invalid_argument", "resourceId is required", nil)
	}
	view, err := lib.GetResource(ctx, resourceID)
	if err != nil {
		res, _, _ := mapToolError[struct{}](err, logf)
		return nil, res
	}
	sourceID := strings.TrimSpace(rawSourceID)
	if sourceID != "" {
		for i := range view.Sources {
			if view.Sources[i].ID == sourceID {
				return &view.Sources[i], nil
			}
		}
		return nil, toolErrorResult("not_found", "source not found on resource", nil)
	}
	for i := range view.Sources {
		if view.Sources[i].IsPreferred {
			return &view.Sources[i], nil
		}
	}
	if len(view.Sources) > 0 {
		return &view.Sources[0], nil
	}
	return nil, toolErrorResult("not_found", "resource has no sources", nil)
}

func validateOpenTarget(src *core.Source) (string, *mcpSDK.CallToolResult) {
	switch src.Type {
	case storage.SourceTypeFile:
		return validateOSFilePath(src.Location, true, true)
	case storage.SourceTypeURL:
		trimmedURL, err := validateHTTPURL(src.Location)
		if err != nil {
			return "", toolErrorResult("constraint_violation", err.Error(), nil)
		}
		return trimmedURL, nil
	default:
		return "", toolErrorResult("unsupported_source_kind", fmt.Sprintf("unsupported source type %q", src.Type), nil)
	}
}

// isUnsafeWindowsPathForm 拦截 Windows UNC 网络共享路径、NTFS 交替数据流（ADS）以及尾随点/空格文件名。
func isUnsafeWindowsPathForm(raw string) bool {
	trimmed := strings.TrimSpace(raw)
	if strings.HasPrefix(trimmed, `\\`) || strings.HasPrefix(trimmed, `//`) {
		return true
	}
	// 盘符之后（index >= 2）再出现 ':' 视为 NTFS ADS（如 C:\a\evil.exe:stream.png）。
	rest := trimmed
	if len(rest) >= 2 && ((rest[0] >= 'a' && rest[0] <= 'z') || (rest[0] >= 'A' && rest[0] <= 'Z')) && rest[1] == ':' {
		rest = rest[2:]
	}
	if strings.ContainsRune(rest, ':') {
		return true
	}
	base := filepath.Base(trimmed)
	if base != "" && base != "." && base != ".." {
		last := base[len(base)-1]
		if last == '.' || last == ' ' {
			return true
		}
	}
	return false
}

// validateOSFilePath 执行两段式文件校验：
//  1. 拒绝 UNC/NTFS ADS/尾随点空格，归一化路径 + EvalSymlinks + os.Stat 确认目标存在（必要时校验为常规文件）；
//  2. requireSafeExt 为 true 时同时对原路径与符号链接解析后的真实路径校验被动安全扩展名白名单，防符号链接绕过。
func validateOSFilePath(rawPath string, requireRegular bool, requireSafeExt bool) (string, *mcpSDK.CallToolResult) {
	if runtime.GOOS == "windows" && isUnsafeWindowsPathForm(rawPath) {
		return "", toolErrorResult("constraint_violation", "UNC paths, alternate data streams, and trailing dot/space filenames are not allowed", nil)
	}
	clean, err := normalize.FilePath(rawPath)
	if err != nil {
		return "", toolErrorResult("constraint_violation", fmt.Sprintf("invalid file path: %v", err), nil)
	}
	if runtime.GOOS == "windows" && isUnsafeWindowsPathForm(clean) {
		return "", toolErrorResult("constraint_violation", "UNC paths, alternate data streams, and trailing dot/space filenames are not allowed", nil)
	}
	resolved, err := filepath.EvalSymlinks(clean)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", toolErrorResult("not_found", "source file does not exist on disk", nil)
		}
		return "", toolErrorResult("constraint_violation", fmt.Sprintf("failed to resolve file path: %v", err), nil)
	}
	resolved = filepath.Clean(resolved)
	if runtime.GOOS == "windows" && isUnsafeWindowsPathForm(resolved) {
		return "", toolErrorResult("constraint_violation", "resolved target path is not allowed", nil)
	}
	info, err := os.Stat(resolved)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", toolErrorResult("not_found", "source file does not exist on disk", nil)
		}
		return "", toolErrorResult("os_action_failed", "source file is not accessible", nil)
	}
	if requireRegular && !info.Mode().IsRegular() {
		return "", toolErrorResult("constraint_violation", "target must be a regular file", nil)
	}
	if requireSafeExt {
		rawExt := strings.ToLower(filepath.Ext(clean))
		resolvedExt := strings.ToLower(filepath.Ext(resolved))
		if !safeOpenExtensions[rawExt] || !safeOpenExtensions[resolvedExt] {
			return "", toolErrorResult("constraint_violation", fmt.Sprintf("file extension %q is not allowed for os_open_resource", resolvedExt), nil)
		}
	}
	return resolved, nil
}

func validateHTTPURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return "", errors.New("invalid http/https URL")
	}
	switch strings.ToLower(parsed.Scheme) {
	case "http", "https":
		return trimmed, nil
	default:
		return "", fmt.Errorf("disallowed URL scheme %q (only http and https are permitted)", parsed.Scheme)
	}
}

func sanitizeErrorText(msg string) string {
	return urlCredentialsPattern.ReplaceAllString(msg, "$1")
}

func mapOSExecutionError[Out any](err error, logf func(format string, args ...any)) (*mcpSDK.CallToolResult, Out, error) {
	var zero Out
	safeMsg := sanitizeErrorText(err.Error())
	switch {
	case errors.Is(err, remote.ErrSSRFBlocked),
		errors.Is(err, ErrOSActionConstraint):
		return toolErrorResult("constraint_violation", safeMsg, nil), zero, nil
	case errors.Is(err, context.DeadlineExceeded), errors.Is(err, context.Canceled):
		return toolErrorResult("timeout", "request timed out or was cancelled", nil), zero, nil
	default:
		if logf != nil {
			logf("interweave: mcp os action failed: %s", safeMsg)
		}
		return toolErrorResult("os_action_failed", safeMsg, nil), zero, nil
	}
}
