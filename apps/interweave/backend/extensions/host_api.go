package extensions

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// ExtensionMCPTool 描述扩展子进程声明的 MCP 工具元信息。
type ExtensionMCPTool struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	InputSchema json.RawMessage `json:"inputSchema,omitempty"`
}

// HostProbeResult 描述 host.library.probeUrl 的探测结果。
type HostProbeResult struct {
	URL         string `json:"url"`
	Title       string `json:"title,omitempty"`
	Description string `json:"description,omitempty"`
	ContentType string `json:"contentType,omitempty"`
	StatusCode  int    `json:"statusCode,omitempty"`
	Reachable   bool   `json:"reachable"`
}

// HostUpsertInput 描述 host.library.upsertUrlResource 的写入参数。
// ExtensionID 由宿主 dispatcher 自动注入，不信任子进程传入值。
type HostUpsertInput struct {
	ExtensionID string            `json:"extensionId"`
	ScopeID     string            `json:"scopeId"`
	ExternalID  string            `json:"externalId,omitempty"`
	URL         string            `json:"url"`
	Title       string            `json:"title,omitempty"`
	Description string            `json:"description,omitempty"`
	Tags        []string          `json:"tags,omitempty"`
	Metadata    map[string]string `json:"metadata,omitempty"`
}

// HostUpsertOutcome 描述 host.library.upsertUrlResource 的结果。
type HostUpsertOutcome struct {
	ResourceID string `json:"resourceId"`
	Created    bool   `json:"created"`
	Updated    bool   `json:"updated"`
	Skipped    bool   `json:"skipped,omitempty"`
}

// HostTag 描述受保护标签信息。
type HostTag struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// HostSearchQuery 描述 host.library.searchResources 的查询条件。
type HostSearchQuery struct {
	ScopeID string `json:"scopeId,omitempty"`
	Query   string `json:"query,omitempty"`
	Limit   int    `json:"limit,omitempty"`
	Offset  int    `json:"offset,omitempty"`
}

// HostSearchResultItem 描述单条检索结果。
type HostSearchResultItem struct {
	ID         string `json:"id"`
	ScopeID    string `json:"scopeId,omitempty"`
	ExternalID string `json:"externalId,omitempty"`
	URL        string `json:"url,omitempty"`
	Title      string `json:"title,omitempty"`
}

// HostSearchResult 描述 host.library.searchResources 的返回结果。
type HostSearchResult struct {
	Items []HostSearchResultItem `json:"items"`
	Total int                    `json:"total"`
}

// HostFetchRequest 描述 host.net.fetch 的请求参数。
type HostFetchRequest struct {
	URL     string            `json:"url"`
	Method  string            `json:"method,omitempty"`
	Headers map[string]string `json:"headers,omitempty"`
	Body    string            `json:"body,omitempty"`
	Timeout time.Duration     `json:"-"`
}

// HostFetchResponse 描述 host.net.fetch 的响应结果。
type HostFetchResponse struct {
	StatusCode int               `json:"statusCode"`
	Headers    map[string]string `json:"headers,omitempty"`
	Body       string            `json:"body"`
	FinalURL   string            `json:"finalUrl,omitempty"`
	Truncated  bool              `json:"truncated,omitempty"`
}

// HostLibraryAPI 是扩展子进程访问宿主资源库的窄接口，避免直接耦合 library/core。
type HostLibraryAPI interface {
	ProbeURLForExtension(ctx context.Context, targetURL string, budget time.Duration) (HostProbeResult, error)
	UpsertExtensionURLResource(ctx context.Context, in HostUpsertInput) (HostUpsertOutcome, error)
	ProtectTagForExtension(ctx context.Context, extensionID, scopeID, rawTagName string) (HostTag, error)
	UnprotectTagsForExtensionScope(ctx context.Context, extensionID, scopeID string) error
	UnprotectAllTagsForExtension(ctx context.Context, extensionID string) error
	ReconcileExtensionProtectedTags(ctx context.Context, extensionID string, activeScopes []string) (int, error)
	DeleteExtensionScopeResources(ctx context.Context, extensionID, scopeID string, removeUnedited bool) ([]string, error)
	SearchExtensionResources(ctx context.Context, extensionID string, query HostSearchQuery) (HostSearchResult, error)
	EmitExtensionBatchApplied(scopeID string, addedIDs, updatedIDs, removedIDs []string)
}

// HostNetFetcher 是扩展子进程受控出站网络请求的窄接口，避免直接耦合 remote.ExtensionFetcher。
type HostNetFetcher interface {
	Fetch(ctx context.Context, req HostFetchRequest) (HostFetchResponse, error)
}

// hostDispatcher 负责将子进程发来的 host.* RPC 回调分发至宿主能力接口，
// 并强制注入当前 extensionID，严防子进程伪造其他扩展 ID。
type hostDispatcher struct {
	extensionID  string
	connectivity Connectivity
	library      HostLibraryAPI
	netFetcher   HostNetFetcher
	emitter      EventEmitter
}

func (d *hostDispatcher) handle(ctx context.Context, method string, params json.RawMessage) (any, error) {
	switch method {
	case "host.library.probeUrl":
		if d.library == nil {
			return nil, &rpcError{Code: rpcCodeInternalError, Message: "host library api is not configured"}
		}
		var p struct {
			URL      string `json:"url"`
			BudgetMs int64  `json:"budgetMs,omitempty"`
		}
		if err := unmarshalParams(params, &p); err != nil {
			return nil, err
		}
		budget := time.Duration(p.BudgetMs) * time.Millisecond
		return d.library.ProbeURLForExtension(ctx, p.URL, budget)

	case "host.library.upsertUrlResource":
		if d.library == nil {
			return nil, &rpcError{Code: rpcCodeInternalError, Message: "host library api is not configured"}
		}
		var in HostUpsertInput
		if err := unmarshalParams(params, &in); err != nil {
			return nil, err
		}
		// 强制覆盖为宿主侧鉴权后的扩展 ID
		in.ExtensionID = d.extensionID
		return d.library.UpsertExtensionURLResource(ctx, in)

	case "host.library.protectTag":
		if d.library == nil {
			return nil, &rpcError{Code: rpcCodeInternalError, Message: "host library api is not configured"}
		}
		var p struct {
			ScopeID string `json:"scopeId"`
			Name    string `json:"name"`
		}
		if err := unmarshalParams(params, &p); err != nil {
			return nil, err
		}
		return d.library.ProtectTagForExtension(ctx, d.extensionID, p.ScopeID, p.Name)

	case "host.library.unprotectScopeTags":
		if d.library == nil {
			return nil, &rpcError{Code: rpcCodeInternalError, Message: "host library api is not configured"}
		}
		var p struct {
			ScopeID string `json:"scopeId"`
		}
		if err := unmarshalParams(params, &p); err != nil {
			return nil, err
		}
		if err := d.library.UnprotectTagsForExtensionScope(ctx, d.extensionID, p.ScopeID); err != nil {
			return nil, err
		}
		return map[string]bool{"ok": true}, nil

	case "host.library.reconcileProtectedTags":
		if d.library == nil {
			return nil, &rpcError{Code: rpcCodeInternalError, Message: "host library api is not configured"}
		}
		var p struct {
			ActiveScopes []string `json:"activeScopes"`
		}
		if err := unmarshalParams(params, &p); err != nil {
			return nil, err
		}
		count, err := d.library.ReconcileExtensionProtectedTags(ctx, d.extensionID, p.ActiveScopes)
		if err != nil {
			return nil, err
		}
		return map[string]int{"removedCount": count}, nil

	case "host.library.deleteScopeResources":
		if d.library == nil {
			return nil, &rpcError{Code: rpcCodeInternalError, Message: "host library api is not configured"}
		}
		var p struct {
			ScopeID        string `json:"scopeId"`
			RemoveUnedited bool   `json:"removeUnedited"`
		}
		if err := unmarshalParams(params, &p); err != nil {
			return nil, err
		}
		removed, err := d.library.DeleteExtensionScopeResources(ctx, d.extensionID, p.ScopeID, p.RemoveUnedited)
		if err != nil {
			return nil, err
		}
		return map[string][]string{"removedIds": removed}, nil

	case "host.library.searchResources":
		if d.library == nil {
			return nil, &rpcError{Code: rpcCodeInternalError, Message: "host library api is not configured"}
		}
		var query HostSearchQuery
		if err := unmarshalParams(params, &query); err != nil {
			return nil, err
		}
		return d.library.SearchExtensionResources(ctx, d.extensionID, query)

	case "host.library.emitBatchApplied":
		if d.library == nil {
			return nil, &rpcError{Code: rpcCodeInternalError, Message: "host library api is not configured"}
		}
		var p struct {
			ScopeID    string   `json:"scopeId"`
			AddedIDs   []string `json:"addedIds"`
			UpdatedIDs []string `json:"updatedIds"`
			RemovedIDs []string `json:"removedIds"`
		}
		if err := unmarshalParams(params, &p); err != nil {
			return nil, err
		}
		d.library.EmitExtensionBatchApplied(p.ScopeID, p.AddedIDs, p.UpdatedIDs, p.RemovedIDs)
		return map[string]bool{"ok": true}, nil

	case "host.net.fetch":
		if d.connectivity != ConnectivityOnline {
			return nil, &rpcError{
				Code:    rpcCodeInvalidRequest,
				Message: fmt.Sprintf("extension %s is offline and cannot perform host.net.fetch", d.extensionID),
			}
		}
		if d.netFetcher == nil {
			return nil, &rpcError{Code: rpcCodeInternalError, Message: "host net fetcher is not configured"}
		}
		var p struct {
			URL       string            `json:"url"`
			Method    string            `json:"method,omitempty"`
			Headers   map[string]string `json:"headers,omitempty"`
			Body      string            `json:"body,omitempty"`
			TimeoutMs int64             `json:"timeoutMs,omitempty"`
		}
		if err := unmarshalParams(params, &p); err != nil {
			return nil, err
		}
		return d.netFetcher.Fetch(ctx, HostFetchRequest{
			URL:     p.URL,
			Method:  p.Method,
			Headers: p.Headers,
			Body:    p.Body,
			Timeout: time.Duration(p.TimeoutMs) * time.Millisecond,
		})

	case "host.events.emit":
		var p struct {
			Event   string `json:"event"`
			Payload any    `json:"payload"`
		}
		if err := unmarshalParams(params, &p); err != nil {
			return nil, err
		}
		if strings.TrimSpace(p.Event) == "" {
			return nil, &rpcError{Code: rpcCodeInvalidParams, Message: "event name is required"}
		}
		if d.emitter != nil {
			d.emitter(CustomEventName, ExtensionCustomEvent{
				ExtensionID: d.extensionID,
				Event:       p.Event,
				Payload:     p.Payload,
			})
		}
		return map[string]bool{"ok": true}, nil

	default:
		return nil, &rpcError{
			Code:    rpcCodeMethodNotFound,
			Message: fmt.Sprintf("unknown host method: %s", method),
		}
	}
}

func unmarshalParams(raw json.RawMessage, out any) error {
	if len(raw) == 0 || strings.TrimSpace(string(raw)) == "null" {
		return nil
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return &rpcError{
			Code:    rpcCodeInvalidParams,
			Message: fmt.Sprintf("invalid params: %v", err),
		}
	}
	return nil
}
