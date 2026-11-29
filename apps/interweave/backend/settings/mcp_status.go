package settings

// MCPStatusChangedEventName 是 MCP 运行态跃迁的推送事件名。
// 前端通过 GetMCPStatus 拉取初始态并订阅此事件，两者共用 MCPStatus 单一契约。
const MCPStatusChangedEventName = "mcp:status-changed"

// MCP 监听端口合法闭区间，禁止特权端口（<1024）与随机端口（0）。
const (
	MinMCPPort = 1024
	MaxMCPPort = 65535
)

// DefaultMCPPort 返回当前构建模式（dev / production）对应的默认 MCP 监听端口。
func DefaultMCPPort() int {
	return defaultMCPPort
}

// IsValidMCPPort 校验端口是否位于非特权合法范围内。
func IsValidMCPPort(port int) bool {
	return port >= MinMCPPort && port <= MaxMCPPort
}

// MCPState 是 MCP 服务运行态的封闭枚举。
type MCPState string

const (
	MCPStateStopped MCPState = "stopped"
	MCPStateRunning MCPState = "running"
	MCPStateError   MCPState = "error"
)

// MCPStatus 是面向前端与事件的 MCP 易失运行态只读快照（与持久化 Settings 解耦）。
type MCPStatus struct {
	State       MCPState `json:"state"`
	ListenAddr  string   `json:"listenAddr"`
	DesiredPort int      `json:"desiredPort"`
	LastError   string   `json:"lastError"`
	UpdatedAt   string   `json:"updatedAt"`
}

// MCPStatusProvider 由组合根（main.go）注入，使 settings.Service 在遵守 ADR-0008 allowlist
// 的前提下只读暴露运行态，而不反向导入 backend/mcp。
type MCPStatusProvider func() MCPStatus

// MCPRetryFunc 由组合根注入，允许用户在释放冲突端口后显式触发一次重协调。
type MCPRetryFunc func()

// DefaultMCPStatus 返回未注入或尚未启用时的标准停止态快照。
func DefaultMCPStatus(desiredPort int) MCPStatus {
	return MCPStatus{
		State:       MCPStateStopped,
		DesiredPort: desiredPort,
	}
}
