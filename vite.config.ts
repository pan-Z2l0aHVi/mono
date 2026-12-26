import type { UserConfig } from 'vite-plus'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isVerbose = isCI || Boolean(process.env.MONO_VERBOSE_LOGS)

const INTERWEAVE_SRC_FILES = ['apps/interweave/frontend/src/**/*.{js,mjs,cjs,ts,jsx,tsx,vue}']
const APP_SRC_FILES = [
  'apps/vue-web-ui-demo/src/**/*.{js,mjs,cjs,ts,jsx,tsx,vue}',
  'apps/react-web-ui-demo/src/**/*.{js,mjs,cjs,ts,jsx,tsx,vue}',
  'apps/dev-kit-demo/src/**/*.{js,mjs,cjs,ts,jsx,tsx,vue}',
  'apps/interweave-demo/src/**/*.{js,mjs,cjs,ts,jsx,tsx,vue}',
  'apps/official-website/src/**/*.{js,mjs,cjs,ts,jsx,tsx,vue}',
  'apps/interweave/extensions/text-editor/src/**/*.{js,mjs,cjs,ts,jsx,tsx,vue}',
  ...INTERWEAVE_SRC_FILES
]
const TEST_FILES = ['**/*.{test,spec}.{js,mjs,cjs,ts,jsx,tsx}']
const APP_WEB_UI_EXEMPT_FILES = [
  ...TEST_FILES,
  // codeblock-sandbox 的 iframe 运行时入口需要向沙箱全量注册 web-ui 自定义元素。
  'apps/dev-kit-demo/src/sandbox-client.ts',
  // text-editor 扩展通过宿主 import-map 外部化共享运行时模块 `@greypan/web-ui`。
  'apps/interweave/extensions/text-editor/src/index.ts'
]
const INTERWEAVE_WAILS_RUNTIME_ALLOWLIST = [
  'apps/interweave/frontend/src/app/index.vue',
  'apps/interweave/frontend/src/app/components/app-layout/index.vue',
  'apps/interweave/frontend/src/services/**'
]
const HOOK_AND_BOOTSTRAP_FILES = ['.agents/hooks/*.mjs', 'scripts/checks/check-pre-push.mjs']

const RESTRICT_WEB_UI_ROOT = {
  paths: [
    {
      name: '@greypan/web-ui',
      allowTypeImports: true,
      message:
        '禁止从 @greypan/web-ui 根入口做值导入或副作用导入（会触发全量组件注册），请改用 @greypan/web-ui/components/* 子路径；仅 import type 允许从根入口导入。'
    }
  ]
}
const RESTRICT_MONOREPO_KIT_SRC = {
  patterns: [
    {
      group: ['@greypan/monorepo-kit/src', '@greypan/monorepo-kit/src/**'],
      message:
        '消费方只能经包名读取 dist/，禁止跨包引用 @greypan/monorepo-kit/src（避免绕过构建产物与 exports 边界，且纯 Node 脚本无法直接加载未编译的 .ts 源码）。'
    }
  ]
}
const RESTRICT_MONOREPO_KIT_ALL = {
  paths: [
    {
      name: '@greypan/monorepo-kit',
      message:
        'hooks 与 pre-push 启动层必须保持零 @greypan/monorepo-kit 依赖（需由系统 node 直接执行且不依赖构建产物），仅使用 Node 内置模块与同目录相对导入。'
    }
  ],
  patterns: [
    {
      group: ['@greypan/monorepo-kit/**'],
      message:
        'hooks 与 pre-push 启动层必须保持零 @greypan/monorepo-kit 依赖（需由系统 node 直接执行且不依赖构建产物），仅使用 Node 内置模块与同目录相对导入。'
    }
  ]
}
const RESTRICT_WAILS_RUNTIME = {
  paths: [
    {
      name: '@wailsio/runtime',
      message:
        '仅 apps/interweave/frontend/src/app/{index.vue,components/app-layout/index.vue} 与 src/services/** 允许直接 import @wailsio/runtime，其余层请经 services/ 封装。'
    }
  ]
}

export default {
  lint: {
    jsPlugins: [
      { name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' },
      { name: 'shadcn', specifier: '@shadcn/lint' }
    ],
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
      // `.mdm-*` 是 md-to-meta 生成进 theme.css 的正文版式类，不归 Tailwind 管；不登记的话
      // `no-unknown-classes` 会把宿主里挂的这些 class 判成拼写错误。
      'shadcn/no-unknown-classes': ['error', { allow: ['mdm-*'] }],
      'shadcn/no-inline-styles': 'error',
      'shadcn/require-static-classes': 'error'
    },
    ignorePatterns: [
      '**/routeTree.gen.ts',
      '**/auto-imports.d.ts',
      '**/typed-router.d.ts',
      'apps/interweave/frontend/bindings/**',
      // demo 生成物：meta 是给 Rollup 的静态投影，code 文件是 markdown 围栏的逐字节副本。
      // 两者都不能被 lint / format 改写——改写就破坏「围栏字节 = 落盘文件 = 页面文本」的一致；
      // 只收窄到这三个 demo 的 output，不顺手豁免其它包里的生成物（如 web-ui 的 icons/generated）。
      'apps/*/src/generated/**',
      // skill 实体目录及其 `agents` / `claude` 软链面与 `fmt.ignorePatterns` 保持一致：
      // 内容是同步进来的第三方与自撰 skill（含 `skills-lock.json` 登记项），不由本仓改写。
      'skills/**',
      '.agents/skills/**',
      '.agents/skills-vendored/**',
      // `.claude` 下的 skills / rules 都是指向 `.agents` 的软链面，忽略路径字符串避免重复遍历。
      '.claude/**'
    ],
    overrides: [
      {
        files: ['**/*.{js,mjs,cjs,jsx,ts,tsx,vue}'],
        rules: {
          'constructor-super': 'error',
          'for-direction': 'error',
          'getter-return': 'error',
          'no-async-promise-executor': 'error',
          'no-case-declarations': 'error',
          'no-class-assign': 'error',
          'no-compare-neg-zero': 'error',
          'no-cond-assign': 'error',
          'no-const-assign': 'error',
          'no-console': 'off',
          'no-constant-binary-expression': 'error',
          'no-constant-condition': 'error',
          'no-control-regex': 'error',
          'no-debugger': 'error',
          'no-delete-var': 'error',
          'no-dupe-class-members': 'error',
          'no-dupe-else-if': 'error',
          'no-dupe-keys': 'error',
          'no-duplicate-case': 'error',
          'no-empty': 'error',
          'no-empty-character-class': 'error',
          'no-empty-pattern': 'error',
          'no-empty-static-block': 'error',
          'no-ex-assign': 'error',
          'no-extra-boolean-cast': 'error',
          'no-fallthrough': 'error',
          'no-func-assign': 'error',
          'no-global-assign': 'error',
          'no-import-assign': 'error',
          'no-invalid-regexp': 'error',
          'no-irregular-whitespace': 'error',
          'no-loss-of-precision': 'error',
          'no-misleading-character-class': 'error',
          'no-new-native-nonconstructor': 'error',
          'no-nonoctal-decimal-escape': 'error',
          'no-obj-calls': 'error',
          'no-prototype-builtins': 'error',
          'no-redeclare': 'error',
          'no-regex-spaces': 'error',
          // `== null` 是同时匹配 null 与 undefined 的惯用写法，交给 `smart` 放行；
          // 其余比较一律要求严格相等。
          eqeqeq: ['error', 'smart'],
          'no-self-assign': 'error',
          'no-setter-return': 'error',
          'no-shadow-restricted-names': 'error',
          'no-sparse-arrays': 'error',
          'no-this-before-super': 'error',
          'no-undef': 'error',
          'no-unexpected-multiline': 'error',
          'no-unreachable': 'error',
          'no-unsafe-finally': 'error',
          'no-unsafe-negation': 'error',
          'no-unsafe-optional-chaining': 'error',
          'no-unused-labels': 'error',
          'no-unused-private-class-members': 'error',
          'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
          'no-useless-backreference': 'error',
          'no-useless-catch': 'error',
          'no-useless-escape': 'error',
          'no-with': 'error',
          'require-yield': 'error',
          'use-isnan': 'error',
          'valid-typeof': 'error',
          'unicorn/no-anonymous-default-export': 'error'
        },
        env: {
          browser: true,
          es2026: true,
          node: true
        }
      },
      {
        files: ['**/*.{ts,tsx,vue}'],
        plugins: ['import'],
        rules: {
          '@typescript-eslint/no-explicit-any': 'warn',
          '@typescript-eslint/no-unsafe-declaration-merging': 'warn',

          'constructor-super': 'off',
          'getter-return': 'off',
          'no-class-assign': 'off',
          'no-const-assign': 'off',
          'no-dupe-class-members': 'off',
          'no-dupe-keys': 'off',
          'no-func-assign': 'off',
          'no-import-assign': 'off',
          'no-new-native-nonconstructor': 'off',
          'no-obj-calls': 'off',
          'no-setter-return': 'off',
          'no-this-before-super': 'off',
          'no-undef': 'off',
          'no-unreachable': 'off',
          'no-unsafe-negation': 'off',
          'no-var': 'error',
          'no-with': 'off',
          'prefer-const': 'error',
          'prefer-rest-params': 'error',
          'prefer-spread': 'error',
          '@typescript-eslint/ban-ts-comment': 'error',
          'no-array-constructor': 'error',
          '@typescript-eslint/no-duplicate-enum-values': 'error',
          '@typescript-eslint/no-empty-object-type': 'error',
          '@typescript-eslint/no-extra-non-null-assertion': 'error',
          '@typescript-eslint/no-misused-new': 'error',
          '@typescript-eslint/no-namespace': 'error',
          '@typescript-eslint/no-non-null-asserted-optional-chain': 'warn',
          '@typescript-eslint/no-require-imports': 'error',
          '@typescript-eslint/no-this-alias': 'error',
          '@typescript-eslint/no-unnecessary-type-constraint': 'error',
          '@typescript-eslint/no-unsafe-function-type': 'error',
          'no-unused-expressions': 'error',
          '@typescript-eslint/no-wrapper-object-types': 'error',
          '@typescript-eslint/prefer-as-const': 'error',
          '@typescript-eslint/prefer-namespace-keyword': 'error',
          // 以下为类型感知的异步 / 收窄规则：当前代码零残留或只需少量改动，
          // 用来防止 `async` 结果被丢弃、在布尔位置塞 Promise，以及联合类型 switch 漏分支。
          '@typescript-eslint/no-floating-promises': 'error',
          '@typescript-eslint/await-thenable': 'error',
          '@typescript-eslint/no-misused-promises': 'error',
          '@typescript-eslint/switch-exhaustiveness-check': ['error', { considerDefaultExhaustiveForUnions: true }],
          // 与 `verbatimModuleSyntax` 配套：只作类型的导入必须显式 `import type`。
          '@typescript-eslint/consistent-type-imports': 'error',
          '@typescript-eslint/no-unnecessary-boolean-literal-compare': 'error',
          'import/no-duplicates': 'error'
        }
      },
      {
        files: ['**/*.vue'],
        plugins: ['vue'],
        rules: {
          'vue/no-arrow-functions-in-watch': 'error',
          'vue/no-deprecated-destroyed-lifecycle': 'error',
          'vue/no-export-in-script-setup': 'error',
          'vue/no-lifecycle-after-await': 'error',
          'vue/prefer-import-from-vue': 'error',
          'vue/valid-define-emits': 'error',
          'vue/valid-define-props': 'error',
          'vue/no-multiple-slot-args': 'warn',
          'vue/no-required-prop-with-default': 'warn'
        }
      },
      {
        files: ['apps/react-web-ui-demo/**/*.{js,jsx,ts,tsx}', '**/*.{jsx,tsx}'],
        plugins: ['react', 'jsx-a11y'],
        rules: {
          'jsx-a11y/alt-text': 'error',
          'jsx-a11y/anchor-ambiguous-text': 'error',
          'jsx-a11y/anchor-has-content': 'error',
          'jsx-a11y/anchor-is-valid': 'error',
          'jsx-a11y/aria-activedescendant-has-tabindex': 'error',
          'jsx-a11y/aria-props': 'error',
          'jsx-a11y/aria-proptypes': 'error',
          'jsx-a11y/aria-role': 'error',
          'jsx-a11y/aria-unsupported-elements': 'error',
          'jsx-a11y/autocomplete-valid': 'error',
          'jsx-a11y/click-events-have-key-events': 'error',
          'jsx-a11y/control-has-associated-label': 'error',
          'jsx-a11y/heading-has-content': 'error',
          'jsx-a11y/html-has-lang': 'error',
          'jsx-a11y/iframe-has-title': 'error',
          'jsx-a11y/img-redundant-alt': 'error',
          'jsx-a11y/interactive-supports-focus': 'error',
          'jsx-a11y/label-has-associated-control': 'error',
          'jsx-a11y/lang': 'error',
          'jsx-a11y/media-has-caption': 'error',
          'jsx-a11y/mouse-events-have-key-events': 'error',
          'jsx-a11y/no-access-key': 'error',
          'jsx-a11y/no-aria-hidden-on-focusable': 'error',
          'jsx-a11y/no-autofocus': 'error',
          'jsx-a11y/no-distracting-elements': 'error',
          'jsx-a11y/no-interactive-element-to-noninteractive-role': 'error',
          'jsx-a11y/no-noninteractive-element-interactions': 'error',
          'jsx-a11y/no-noninteractive-element-to-interactive-role': 'error',
          'jsx-a11y/no-noninteractive-tabindex': 'error',
          'jsx-a11y/no-redundant-roles': 'error',
          'jsx-a11y/no-static-element-interactions': 'error',
          // WAI-ARIA Window Splitter (role="separator")、导航分组 (role="group") 及 <web-ui-*> 自定义元素显式标 role 时该规则误报率高
          'jsx-a11y/prefer-tag-over-role': 'off',
          'jsx-a11y/role-has-required-aria-props': 'error',
          'jsx-a11y/role-supports-aria-props': 'error',
          'jsx-a11y/scope': 'error',
          'jsx-a11y/tabindex-no-positive': 'error',
          'react/display-name': 'off',
          'react/jsx-key': 'error',
          'react/jsx-no-comment-textnodes': 'error',
          'react/jsx-no-duplicate-props': 'error',
          'react/jsx-no-target-blank': 'error',
          'react/jsx-no-undef': 'error',
          'react/no-children-prop': 'error',
          'react/no-danger-with-children': 'error',
          'react/no-direct-mutation-state': 'error',
          'react/no-find-dom-node': 'error',
          'react/no-is-mounted': 'error',
          'react/no-render-return-value': 'error',
          'react/no-string-refs': 'error',
          'react/no-unescaped-entities': 'error',
          'react/no-unknown-property': 'error',
          'react/no-unsafe': 'off',
          'react/react-in-jsx-scope': 'off',
          'react/require-render-return': 'error',
          'react/rules-of-hooks': 'error',
          'react/exhaustive-deps': 'warn',
          'react/only-export-components': 'off'
        }
      },
      {
        files: ['**/*.{test,spec}.{js,ts,jsx,tsx}'],
        rules: {
          'vitest/expect-expect': 'error',
          'vitest/no-conditional-expect': 'error',
          'vitest/no-disabled-tests': 'warn',
          'vitest/no-duplicate-hooks': 'error',
          'vitest/no-focused-tests': 'error',
          'vitest/no-commented-out-tests': 'error',
          'vitest/no-identical-title': 'error',
          'vitest/no-import-node-test': 'error',
          'vitest/no-interpolation-in-snapshots': 'error',
          'vitest/no-mocks-import': 'error',
          'vitest/no-standalone-expect': 'error',
          'vitest/no-test-return-statement': 'error',
          'vitest/no-unneeded-async-expect-function': 'error',
          'vitest/require-local-test-context-for-concurrent-snapshots': 'error',
          'vitest/valid-describe-callback': 'error',
          'vitest/valid-expect': 'error',
          'no-console': 'off',
          '@typescript-eslint/no-explicit-any': 'off',
          '@typescript-eslint/unbound-method': 'off'
        },
        plugins: ['vitest'],
        env: {
          browser: true,
          node: true,
          vitest: true
        }
      },
      {
        files: ['packages/web-ui/src/components/**/*.ts'],
        rules: {
          '@typescript-eslint/unbound-method': 'off'
        }
      },
      // oxlint 对同名 no-restricted-imports 为整体覆盖而非合并，以下 4 条按由宽到窄排序：
      // 1/4 全仓默认禁跨包引用 @greypan/monorepo-kit/src；2/4 app 源码叠加禁 @greypan/web-ui 根入口；
      // 3/4 Interweave 非壳/非 services 层叠加禁 @wailsio/runtime；4/4 hooks 与 pre-push 禁全部 @greypan/monorepo-kit。
      {
        files: ['**/*.{js,mjs,cjs,jsx,ts,tsx,vue}'],
        excludeFiles: ['packages/monorepo-kit/**', ...HOOK_AND_BOOTSTRAP_FILES],
        rules: {
          'no-restricted-imports': ['error', RESTRICT_MONOREPO_KIT_SRC]
        }
      },
      {
        files: APP_SRC_FILES,
        excludeFiles: APP_WEB_UI_EXEMPT_FILES,
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: RESTRICT_WEB_UI_ROOT.paths,
              patterns: RESTRICT_MONOREPO_KIT_SRC.patterns
            }
          ]
        }
      },
      {
        files: INTERWEAVE_SRC_FILES,
        excludeFiles: [...TEST_FILES, ...INTERWEAVE_WAILS_RUNTIME_ALLOWLIST],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: [...RESTRICT_WEB_UI_ROOT.paths, ...RESTRICT_WAILS_RUNTIME.paths],
              patterns: RESTRICT_MONOREPO_KIT_SRC.patterns
            }
          ]
        }
      },
      {
        files: HOOK_AND_BOOTSTRAP_FILES,
        rules: {
          'no-restricted-imports': ['error', RESTRICT_MONOREPO_KIT_ALL]
        }
      }
    ],
    options: {
      typeAware: true,
      typeCheck: true,
      // warning 也进非零退出：否则 `warn` 级规则（如 no-explicit-any）在 CI 里永远只是提示。
      denyWarnings: true,
      // 规则被移除或代码改掉后，残留的 `oxlint-disable` 注释会静默失去意义。
      reportUnusedDisableDirectives: 'error'
    }
  },
  fmt: {
    printWidth: 120,
    tabWidth: 2,
    useTabs: false,
    singleQuote: true,
    semi: false,
    trailingComma: 'none',
    bracketSpacing: true,
    arrowParens: 'avoid',
    sortPackageJson: false,
    ignorePatterns: [
      '**/routeTree.gen.ts',
      '**/auto-imports.d.ts',
      '**/typed-router.d.ts',
      'apps/interweave/frontend/bindings/**',
      // meta 模块按节点一行铺开、长正文不满足 printWidth；theme.css 由生成器排版；code 文件
      // 是围栏原文的逐字节副本，格式化会破坏它与页面 `<pre>` 的一致性。都只收窄到三个 demo 的 output。
      'apps/*/src/generated/**',
      '.agents/skills/**', // skill 软链面（第三方与仓库自编写）不参与格式检查
      'skills/**', // 自撰写 skill 与依赖镜像的实体目录（GitHub 发现面），同上
      '.agents/skills-vendored/**', // 非依赖第三方 skill 的实体目录，同上
      '**/CHANGELOG.md' // changesets 生成的 changelog，不参与格式检查
    ],
    sortImports: {
      groups: ['side_effect', 'builtin', 'external', 'internal', 'parent', 'sibling', 'index'],
      sortSideEffects: true
    }
  },
  staged: {
    '*.{css,scss,less,html,vue}': 'pnpm exec stylelint --fix --allow-empty-input',
    '*.go': 'gofmt -w',
    '*': 'vp check --fix --no-error-on-unmatched-pattern',
    '*.{js,ts,jsx,tsx,mjs,cjs,html,vue,css,less,scss,go}':
      'pnpm exec cspell --cache --cache-strategy content --no-progress --no-must-find-files'
  },
  test: {
    reporters: isVerbose ? ['default'] : ['agent'],
    silent: isVerbose ? false : 'passed-only',
    env: { CI: isCI ? 'true' : '' },
    attachmentsDir: '.vitest-attachments',
    restoreMocks: true,
    unstubGlobals: true
  }
} satisfies UserConfig
