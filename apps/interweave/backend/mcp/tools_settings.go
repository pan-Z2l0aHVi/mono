package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"
)

// ErrInvalidSettingInput 由组合根注入的 SettingsUpdater 在严格白名单校验失败时返回。
var ErrInvalidSettingInput = errors.New("invalid setting value")

var settingsUpdateInputSchema = map[string]any{
	"type": "object",
	"properties": map[string]any{
		"locale": map[string]any{
			"type":        "string",
			"enum":        []string{"system", "zh-CN", "en"},
			"description": "UI locale preference (system, zh-CN, or en)",
		},
		"appearance": map[string]any{
			"type":        "string",
			"enum":        []string{"system", "light", "dark"},
			"description": "Theme appearance (system, light, or dark)",
		},
		"accent": map[string]any{
			"type":        "string",
			"description": "UI accent preset hex value (e.g. #0088fe)",
		},
		"reducedMotion": map[string]any{
			"type":        "boolean",
			"description": "Whether reduced motion is enabled",
		},
		"minimizeToTrayOnClose": map[string]any{
			"type":        "boolean",
			"description": "Whether closing the window minimizes to system tray",
		},
		"zoom": map[string]any{
			"type":        "integer",
			"description": "UI zoom percentage preset (platform whitelist, e.g. 90, 100, 110, 120)",
		},
	},
	// 允许前置拦截 mcpEnabled/mcpPort 返回 constraint_violation（而非泛化 schema 拒绝），其余未知字段由 handler 返回 invalid_argument。
	"additionalProperties": true,
}

var settingsSnapshotOutputSchema = map[string]any{
	"type": "object",
	"properties": map[string]any{
		"locale":                map[string]any{"type": "string"},
		"appearance":            map[string]any{"type": "string"},
		"accent":                map[string]any{"type": "string"},
		"reducedMotion":         map[string]any{"type": "boolean"},
		"minimizeToTrayOnClose": map[string]any{"type": "boolean"},
		"zoom":                  map[string]any{"type": "integer"},
	},
	"required":             []string{"locale", "appearance", "accent", "reducedMotion", "minimizeToTrayOnClose", "zoom"},
	"additionalProperties": false,
}

var allowedSettingsKeys = map[string]bool{
	"locale":                true,
	"appearance":            true,
	"accent":                true,
	"reducedMotion":         true,
	"minimizeToTrayOnClose": true,
	"zoom":                  true,
}

func registerSettingsTools(
	srv *mcpSDK.Server,
	readSettings SettingsReader,
	updateSettings SettingsUpdater,
	logf func(format string, args ...any),
) {
	if readSettings != nil {
		mcpSDK.AddTool(srv, &mcpSDK.Tool{
			Name:        "settings_get",
			Description: "Get non-sensitive UI preference settings of the running Interweave application (locale, appearance, accent, reducedMotion, minimizeToTrayOnClose, zoom).",
			Annotations: readOnlyAnnotations("Get UI Settings"),
		}, func(_ context.Context, _ *mcpSDK.CallToolRequest, _ SettingsGetInput) (*mcpSDK.CallToolResult, SettingsSnapshot, error) {
			snap := readSettings()
			return nil, SettingsSnapshot{
				Locale:                snap.Locale,
				Appearance:            snap.Appearance,
				Accent:                snap.Accent,
				ReducedMotion:         snap.ReducedMotion,
				MinimizeToTrayOnClose: snap.MinimizeToTrayOnClose,
				Zoom:                  snap.Zoom,
			}, nil
		})
	}

	if updateSettings != nil {
		srv.AddTool(&mcpSDK.Tool{
			Name:         "settings_update",
			Description:  "Update one or more non-sensitive UI preference settings (locale, appearance, accent, reducedMotion, minimizeToTrayOnClose, zoom). Modifying mcpEnabled or mcpPort is forbidden and returns constraint_violation.",
			InputSchema:  settingsUpdateInputSchema,
			OutputSchema: settingsSnapshotOutputSchema,
			Annotations:  makeAnnotations("Update UI Settings", false, false, true, false),
		}, func(ctx context.Context, req *mcpSDK.CallToolRequest) (*mcpSDK.CallToolResult, error) {
			rawArgs := req.Params.Arguments
			if len(rawArgs) == 0 {
				return toolErrorResult("invalid_argument", "at least one setting field must be provided", nil), nil
			}
			var rawMap map[string]json.RawMessage
			if err := json.Unmarshal(rawArgs, &rawMap); err != nil {
				return toolErrorResult("invalid_argument", "arguments must be a JSON object", nil), nil
			}
			if len(rawMap) == 0 {
				return toolErrorResult("invalid_argument", "at least one setting field must be provided", nil), nil
			}
			// 保留键前置拦截（大小写不敏感）：禁止通过 MCP 修改 MCP 自身开关或端口。
			for key := range rawMap {
				if strings.EqualFold(key, "mcpEnabled") {
					return toolErrorResult("constraint_violation", "mcpEnabled cannot be modified via MCP", nil), nil
				}
				if strings.EqualFold(key, "mcpPort") {
					return toolErrorResult("constraint_violation", "mcpPort cannot be modified via MCP", nil), nil
				}
			}
			for key := range rawMap {
				if !allowedSettingsKeys[key] {
					return toolErrorResult("invalid_argument", fmt.Sprintf("unknown setting field %q", key), nil), nil
				}
			}

			var patch SettingsPatchInput
			if err := json.Unmarshal(rawArgs, &patch); err != nil {
				return toolErrorResult("invalid_argument", fmt.Sprintf("invalid setting field type: %v", err), nil), nil
			}
			if patch.Locale == nil &&
				patch.Appearance == nil &&
				patch.Accent == nil &&
				patch.ReducedMotion == nil &&
				patch.MinimizeToTrayOnClose == nil &&
				patch.Zoom == nil {
				return toolErrorResult("invalid_argument", "at least one non-null setting field must be provided", nil), nil
			}

			callCtx, cancel := context.WithTimeout(ctx, toolCallTimeout)
			defer cancel()

			updated, err := updateSettings(callCtx, patch)
			if err != nil {
				if errors.Is(err, ErrInvalidSettingInput) {
					return toolErrorResult("invalid_argument", err.Error(), nil), nil
				}
				res, _, _ := mapToolError[SettingsSnapshot](err, logf)
				return res, nil
			}
			encoded, err := json.Marshal(updated)
			if err != nil {
				if logf != nil {
					logf("interweave: mcp settings_update marshal failed: %v", err)
				}
				return toolErrorResult("internal_error", "internal error", nil), nil
			}
			return &mcpSDK.CallToolResult{
				Content: []mcpSDK.Content{
					&mcpSDK.TextContent{Text: string(encoded)},
				},
				StructuredContent: updated,
			}, nil
		})
	}
}
