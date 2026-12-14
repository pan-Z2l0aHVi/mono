import { defineVueWebComponentBoolProps } from '@greypan/monorepo-kit'

/**
 * Vue 3 对 `<web-ui-*>` 的多词 kebab-case 布尔属性以及 `@vue/runtime-dom` `shouldSetAsProp`
 * 硬编码跳过列表重名的原生属性（`spellcheck`、`draggable`、`translate`、`autocorrect` 等）
 * 会退回 `patchAttr` 并把 `false` 序列化为 `"false"`，被 Lit 解析为 `true`。
 * 须走 `.camelCase` DOM property 绑定，或显式写成 `:attr="cond || undefined"`。
 */
export const vueWebComponentBoolProps = defineVueWebComponentBoolProps({
  componentsDir: 'packages/web-ui/src/components',
  tagPrefix: 'web-ui-',
  nativeCollidingBoolAttrs: [
    'spellcheck',
    'draggable',
    'translate',
    'autocorrect',
    'form',
    'list',
    'type',
    'width',
    'height'
  ],
  vueSearchDirs: ['apps'],
  docsDirs: ['packages/web-ui/docs']
})
