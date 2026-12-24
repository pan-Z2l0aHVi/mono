import { defineTurboInputs } from '@greypan/monorepo-kit'

/**
 * 前端构建从 Go 工具链恢复生成物，缓存键必须覆盖 Go 源码、绑定生成器与 mise pin，
 * 又不能被文档、Go 测试文件、bindings 生成物以及扩展后端/构建产物污染。判据在包里的隔离 workspace 副本上跑 Turbo dry-run，
 * 这里只给本仓的包名、目录与输入清单。
 */
export const interweaveTurboInputs = defineTurboInputs({
  name: 'interweave-turbo-inputs',
  packageName: '@greypan/interweave-frontend',
  packageDir: 'apps/interweave/frontend',
  copiedFiles: [
    'turbo.json',
    'apps/interweave/frontend/turbo.json',
    'apps/interweave/go.mod',
    'apps/interweave/go.sum'
  ],
  requiredInputs: [
    {
      path: 'apps/interweave/backend/model.go',
      contents: 'package backend\n\ntype Model struct{}\n',
      label: 'Go production source',
      change: 'package backend\n\n// production change\ntype Model struct{}\n'
    },
    {
      path: 'apps/interweave/scripts/generate-bindings.mjs',
      contents: 'export const bindings = 1\n',
      label: 'bindings generator',
      change: 'export const bindings = 2\n'
    },
    {
      path: '.mise.toml',
      contents: '[tools]\nnode = "24"\n',
      label: 'mise toolchain pin',
      change: '[tools]\nnode = "24"\n# toolchain fixture change\n'
    }
  ],
  ignoredInputs: [
    {
      path: 'apps/interweave/frontend/README.md',
      contents: 'frontend documentation\n',
      label: 'Markdown',
      change: 'documentation-only edit\n'
    },
    {
      path: 'apps/interweave/backend/model_test.go',
      contents: 'package backend\n\n// test input\n',
      label: 'Go *_test.go files',
      change: 'package backend\n\n// test-only change\n'
    },
    {
      path: 'apps/interweave/frontend/bindings/service.ts',
      contents: 'export const service = 1\n',
      label: 'generated bindings',
      change: 'export const service = 2\n'
    },
    {
      path: 'apps/interweave/frontend/auto-imports.d.ts',
      contents: 'export {}\n',
      label: 'generated auto-import declarations',
      change: 'export { foo }\n'
    },
    {
      path: 'apps/interweave/frontend/typed-router.d.ts',
      contents: 'export {}\n',
      label: 'generated typed router declarations',
      change: 'export { RouteNamedMap }\n'
    },
    {
      path: 'apps/interweave/extensions/foo/backend/main.go',
      contents: 'package main\n\nfunc main() {}\n',
      label: 'extension Go backend source',
      change: 'package main\n\n// edit\nfunc main() {}\n'
    },
    {
      path: 'apps/interweave/extensions/foo/dist/index.mjs',
      contents: 'export default {}\n',
      label: 'extension prebuilt dist output',
      change: 'export default { updated: true }\n'
    },
    {
      path: 'apps/interweave/extensions/foo/README.md',
      contents: 'extension docs\n',
      label: 'extension documentation',
      change: 'extension docs updated\n'
    }
  ]
})
