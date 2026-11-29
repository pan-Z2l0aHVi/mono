// Package mcp 提供 Interweave 内嵌的本机只读 MCP Streamable HTTP 服务端（见 ADR-0027）。
//
// 架构边界：
//   - 不注册 Wails Service，零 Wails 导入，零 backend/settings 导入；
//   - 仅监听 IPv4 127.0.0.1，启用无状态短 JSON 响应模式与纵深安全中间件；
//   - 所有对外 Tool 使用独立白名单 DTO，不直出内部领域或设置结构体；
//   - 由单一协调协程独占全部 net.Listener 与 *http.Server 的生命周期。
package mcp
