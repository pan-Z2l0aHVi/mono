package mcp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/google/jsonschema-go/jsonschema"
	mcpSDK "github.com/modelcontextprotocol/go-sdk/mcp"
)

const (
	builtinRSSSyncExtensionID = "builtin.rss-sync"
	defaultObjectSchemaJSON   = `{"type":"object"}`
)

// ExtensionToolSpec 描述一个由扩展动态注册到内嵌 MCP Server 的工具。
type ExtensionToolSpec struct {
	Name        string
	Description string
	InputSchema json.RawMessage
}

// ExtensionToolCaller 执行动态注册的扩展工具调用，入参与返回值均为 JSON 字符串。
type ExtensionToolCaller func(ctx context.Context, toolName string, argsJSON string) (string, error)

// reservedBuiltinToolNames 列出固定注册的内置 MCP 工具名，防止动态扩展工具同名覆盖。
var reservedBuiltinToolNames = map[string]struct{}{
	"library_search_resources":           {},
	"library_get_resource":               {},
	"library_get_resources_by_ids":       {},
	"library_get_bridge_resources":       {},
	"library_find_resources_by_location": {},
	"library_list_tags":                  {},
	"library_suggest_tags":               {},
	"library_get_global_map":             {},
	"library_get_local_map":              {},
	"library_create_resource":            {},
	"library_batch_create_resources":     {},
	"library_update_resource":            {},
	"library_delete_resource":            {},
	"library_add_source":                 {},
	"library_replace_source":             {},
	"library_set_preferred_source":       {},
	"library_remove_source":              {},
	"library_refresh_source":             {},
	"library_delete_tag":                 {},
	"library_rename_tag":                 {},
	"library_merge_tags":                 {},
	"library_batch_add_tags":             {},
	"library_batch_remove_tags":          {},
	"library_batch_delete_resources":     {},
	"library_batch_restore_sources":      {},
	"library_probe_url_source":           {},
	"os_open_resource":                   {},
	"os_reveal_resource":                 {},
	"os_set_wallpaper":                   {},
	"os_get_default_app":                 {},
	"rss_list_feeds":                     {},
	"rss_preview_feed":                   {},
	"rss_add_feed":                       {},
	"rss_remove_feed":                    {},
	"rss_set_feed_enabled":               {},
	"rss_refresh_feed":                   {},
	"settings_get":                       {},
	"settings_update":                    {},
	"sync_list_folders":                  {},
	"sync_prescan_folder":                {},
	"sync_add_folder":                    {},
	"sync_set_folder_enabled":            {},
	"sync_retry_folder":                  {},
	"sync_remove_folder":                 {},
	"sync_add_exclusion":                 {},
	"sync_remove_exclusion":              {},
	"sync_clear_deleted_file_exclusions": {},
	"sync_confirm_folder_mass_delete":    {},
	"sync_batch_add_exclusion_paths":     {},
	"ui_get_view_state":                  {},
	"ui_apply_filter":                    {},
	"ui_clear_filter":                    {},
	"ui_navigate":                        {},
	"ui_open_drawer":                     {},
	"ui_close_drawer":                    {},
}

func normalizeExtensionIDForToolPrefix(extID string) string {
	s := strings.ToLower(strings.TrimSpace(extID))
	s = strings.ReplaceAll(s, ".", "_")
	s = strings.ReplaceAll(s, "-", "_")
	return s
}

func isValidExtensionToolName(name string) bool {
	if name == "" {
		return false
	}
	for i := 0; i < len(name); i++ {
		c := name[i]
		if !((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_') {
			return false
		}
	}
	return true
}

func expectedExtensionToolPrefix(extID string, isBuiltin bool) string {
	if isBuiltin && extID == builtinRSSSyncExtensionID {
		return "rss_"
	}
	return "ext_" + normalizeExtensionIDForToolPrefix(extID) + "_"
}

func compileExtensionToolSchema(raw json.RawMessage) (json.RawMessage, *jsonschema.Resolved, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		trimmed = []byte(defaultObjectSchemaJSON)
	}
	var schema jsonschema.Schema
	if err := json.Unmarshal(trimmed, &schema); err != nil {
		return nil, nil, fmt.Errorf("invalid JSON schema: %w", err)
	}
	if schema.Type != "object" {
		return nil, nil, fmt.Errorf("inputSchema root type must be 'object', got %q", schema.Type)
	}
	resolved, err := schema.Resolve(nil)
	if err != nil {
		return nil, nil, fmt.Errorf("resolve JSON schema: %w", err)
	}
	normalized := make(json.RawMessage, len(trimmed))
	copy(normalized, trimmed)
	return normalized, resolved, nil
}

// RegisterExtensionTools 先移除指定扩展先前注册的旧工具，再按命名空间与 Schema 预编译校验规则
// 注册新工具，返回最终注册成功的工具名切片（并发安全）。
func (s *Server) RegisterExtensionTools(extID string, isBuiltin bool, tools []ExtensionToolSpec, caller ExtensionToolCaller) []string {
	extID = strings.TrimSpace(extID)
	s.extToolsMu.Lock()
	defer s.extToolsMu.Unlock()

	if prev := s.extToolNames[extID]; len(prev) > 0 {
		s.sdkServer.RemoveTools(prev...)
		delete(s.extToolNames, extID)
	}

	if extID == "" || len(tools) == 0 || caller == nil {
		return nil
	}

	prefix := expectedExtensionToolPrefix(extID, isBuiltin)
	if !isValidExtensionToolName(prefix) {
		s.logf("interweave: mcp extension %q rejected: invalid normalized tool prefix %q", extID, prefix)
		return nil
	}

	registered := make([]string, 0, len(tools))
	seen := make(map[string]struct{}, len(tools))
	occupied := make(map[string]string)
	for otherExtID, names := range s.extToolNames {
		if otherExtID == extID {
			continue
		}
		for _, existingName := range names {
			occupied[existingName] = otherExtID
		}
	}

	for _, spec := range tools {
		name := strings.TrimSpace(spec.Name)
		if !isValidExtensionToolName(name) {
			s.logf("interweave: mcp extension %q tool %q rejected: tool name must match [a-z0-9_]+", extID, spec.Name)
			continue
		}
		if !strings.HasPrefix(name, prefix) || len(name) <= len(prefix) {
			s.logf("interweave: mcp extension %q tool %q rejected: must start with prefix %q", extID, name, prefix)
			continue
		}
		if _, reserved := reservedBuiltinToolNames[name]; reserved {
			s.logf("interweave: mcp extension %q tool %q rejected: conflicts with built-in tool", extID, name)
			continue
		}
		if owner, taken := occupied[name]; taken {
			s.logf("interweave: mcp extension %q tool %q rejected: already registered by extension %q", extID, name, owner)
			continue
		}
		if _, dup := seen[name]; dup {
			s.logf("interweave: mcp extension %q tool %q rejected: duplicate tool name", extID, name)
			continue
		}

		rawSchema, resolved, err := compileExtensionToolSchema(spec.InputSchema)
		if err != nil {
			s.logf("interweave: mcp extension %q tool %q rejected: %v", extID, name, err)
			continue
		}

		toolName := name
		schema := resolved
		fn := caller
		logf := s.logf
		ownerID := extID

		s.sdkServer.AddTool(&mcpSDK.Tool{
			Name:        toolName,
			Description: spec.Description,
			InputSchema: rawSchema,
			Annotations: makeAnnotations(toolName, false, false, false, true),
		}, func(ctx context.Context, req *mcpSDK.CallToolRequest) (*mcpSDK.CallToolResult, error) {
			var rawArgs []byte
			if req != nil && req.Params != nil {
				rawArgs = bytes.TrimSpace(req.Params.Arguments)
			}

			var parsed any
			var argsJSON string
			if len(rawArgs) == 0 || bytes.Equal(rawArgs, []byte("null")) {
				parsed = map[string]any{}
				argsJSON = "{}"
			} else {
				if err := json.Unmarshal(rawArgs, &parsed); err != nil {
					return toolErrorResult("invalid_argument", "invalid JSON arguments: "+err.Error(), nil), nil
				}
				argsJSON = string(rawArgs)
			}

			if err := schema.Validate(parsed); err != nil {
				return toolErrorResult("invalid_argument", err.Error(), nil), nil
			}

			out, err := fn(ctx, toolName, argsJSON)
			if err != nil {
				if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
					return toolErrorResult("timeout", "extension tool timed out or was cancelled", nil), nil
				}
				logf("interweave: mcp extension %q tool %q failed: %v", ownerID, toolName, err)
				return toolErrorResult("internal_error", err.Error(), nil), nil
			}

			return &mcpSDK.CallToolResult{
				Content: []mcpSDK.Content{
					&mcpSDK.TextContent{Text: out},
				},
			}, nil
		})

		seen[toolName] = struct{}{}
		registered = append(registered, toolName)
	}

	if len(registered) > 0 {
		stored := make([]string, len(registered))
		copy(stored, registered)
		s.extToolNames[extID] = stored
	}
	return registered
}

// UnregisterExtensionTools 移除指定扩展当前注册的全部动态 MCP 工具并清理记录（并发安全）。
func (s *Server) UnregisterExtensionTools(extID string) {
	extID = strings.TrimSpace(extID)
	s.extToolsMu.Lock()
	defer s.extToolsMu.Unlock()

	if prev := s.extToolNames[extID]; len(prev) > 0 {
		s.sdkServer.RemoveTools(prev...)
		delete(s.extToolNames, extID)
	}
}
