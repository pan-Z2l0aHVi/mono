// Package i18n 拥有 Interweave Go 侧的语言解析与基于 go-i18n/v2 的国际化文案系统。
//
// 结构约定：
//   - Preference 表示用户在设置中选择的值（system / zh-CN / en）；
//   - Locale 表示解析后的生效语种（zh-CN / en），由 Go 统一探测系统语言并下发给前端与各原生面；
//   - locales/active.<locale>.toml 为标准 go-i18n/v2 资源文件，编译期通过 embed.FS 嵌入；
//   - Bundle / NewLocalizer 暴露标准 go-i18n/v2 能力，T / TData / TPlural / Error / ErrorData / WrapError
//     为各后端模块提供强类型 Key 的简洁调用入口。
package i18n
