import { defineCodeblockTypecheck } from '@greypan/monorepo-kit'

/**
 * 三个文档 demo 站的围栏落盘片段必须能独立编译。
 *
 * README 摘录常省略 import 或把多份互斥示例放进同一条围栏，无法作为独立模块编译；它们的
 * 「页面代码 == markdown 围栏」一致性由各自的 example-docs 契约测试覆盖，不进入本检查面。
 */
export const codeblockTypecheck = defineCodeblockTypecheck({
  apps: ['apps/dev-kit-demo', 'apps/react-web-ui-demo', 'apps/vue-web-ui-demo'],
  excludePrefixes: ['readme/']
})
