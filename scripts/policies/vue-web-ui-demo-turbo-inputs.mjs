import { defineTurboInputs } from '@greypan/monorepo-kit'

/**
 * `@greypan/vue-web-ui-demo` 的 `build` 运行 `vue-tsc --build`，因此 `build` 缓存键必须覆盖
 * `src/__tests__/type-fixtures/` 下的编译期类型护栏，同时排除单测规格与运行时 `fixtures/` 目录。
 */
export const vueWebUiDemoTurboInputs = defineTurboInputs({
  name: 'vue-web-ui-demo-turbo-inputs',
  packageName: '@greypan/vue-web-ui-demo',
  packageDir: 'apps/vue-web-ui-demo',
  tasks: ['build'],
  copiedFiles: ['turbo.json', 'apps/vue-web-ui-demo/turbo.json'],
  requiredInputs: [
    {
      path: 'apps/vue-web-ui-demo/src/__tests__/type-fixtures/event-typing.vue',
      contents: '<script setup lang="ts">\nexport const a = 1\n</script>\n',
      label: 'Vue type fixture',
      change: '<script setup lang="ts">\nexport const a = 2\n</script>\n'
    }
  ],
  ignoredInputs: [
    {
      path: 'apps/vue-web-ui-demo/src/__tests__/sample.spec.ts',
      contents: 'export const spec = 1\n',
      label: 'test spec files',
      change: 'export const spec = 2\n'
    },
    {
      path: 'apps/vue-web-ui-demo/src/__tests__/fixtures/sample.ts',
      contents: 'export const fixture = 1\n',
      label: 'runtime test fixtures',
      change: 'export const fixture = 2\n'
    }
  ]
})
