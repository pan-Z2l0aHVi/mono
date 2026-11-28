import { applyLocale } from '@/i18n'

// 全局注册 wuchale loader 并在测试模块导入前同步/顶层提交默认 zh-CN catalog，
// 确保模块顶层常量（如 PLACEHOLDER_SNAPSHOT）与所有单元/浏览器测试均渲染真实中文文案。
await applyLocale('zh-CN')
