// Package i18n 拥有 Interweave Go 侧的语言解析与双语文案表。
//
// 本包保持纯 Go、零 CGO 依赖：
//   - Preference 表示用户在设置中选择的值（system / zh-CN / en）；
//   - Locale 表示解析后的生效语种（zh-CN / en），由 Go 统一探测系统语言并下发给前端与各原生面；
//   - T / Tf 提供原生菜单、托盘、更新器、设置预设与后端提示的双语查表。
package i18n
