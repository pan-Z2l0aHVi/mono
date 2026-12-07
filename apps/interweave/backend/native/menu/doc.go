// Package menu 构建 Interweave 的顶部菜单树：macOS / Linux 挂原生应用菜单（macOS 为全局
// 系统菜单），Windows 使用 Frameless 一体化顶栏，由前端按 Snapshot 渲染。三端共用一棵树，
// 平台差异集中在 role、窗口菜单与是否注入 App 菜单。
//
// 本包不注册 Wails Service：原生菜单点击由 Go 经 backend/menu 的命令事件送到前端；
// Windows 顶栏的点击与禁用命令上报经 backend/menu 的 Service 回到 Go。
package menu
