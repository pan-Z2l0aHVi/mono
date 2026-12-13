import type { UserConfig } from 'vite-plus'

const isVerbose = Boolean(process.env.CI || process.env.MONO_VERBOSE_LOGS)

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
      // 只收窄到这两个 demo 的 output，不顺手豁免其它包里的生成物（如 web-ui 的 icons/generated）。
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
          'no-redeclare': 'off',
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
          'valid-typeof': 'error'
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

          'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
          'no-redeclare': 'error',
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
        },
        globals: {
          Component: 'writable',
          ComponentPublicInstance: 'writable',
          ComputedRef: 'writable',
          DirectiveBinding: 'writable',
          EffectScope: 'writable',
          ExtractDefaultPropTypes: 'writable',
          ExtractPropTypes: 'writable',
          ExtractPublicPropTypes: 'writable',
          InjectionKey: 'writable',
          MaybeRef: 'writable',
          MaybeRefOrGetter: 'writable',
          PropType: 'writable',
          Ref: 'writable',
          ShallowRef: 'writable',
          Slot: 'writable',
          Slots: 'writable',
          VNode: 'writable',
          WritableComputedRef: 'writable',
          computed: 'writable',
          createApp: 'writable',
          customRef: 'writable',
          defineAsyncComponent: 'writable',
          defineComponent: 'writable',
          effectScope: 'writable',
          getCurrentInstance: 'writable',
          getCurrentScope: 'writable',
          getCurrentWatcher: 'writable',
          inject: 'writable',
          isProxy: 'writable',
          isReactive: 'writable',
          isReadonly: 'writable',
          isRef: 'writable',
          isShallow: 'writable',
          markRaw: 'writable',
          nextTick: 'writable',
          onActivated: 'writable',
          onBeforeMount: 'writable',
          onBeforeUnmount: 'writable',
          onBeforeUpdate: 'writable',
          onDeactivated: 'writable',
          onErrorCaptured: 'writable',
          onMounted: 'writable',
          onRenderTracked: 'writable',
          onRenderTriggered: 'writable',
          onScopeDispose: 'writable',
          onServerPrefetch: 'writable',
          onUnmounted: 'writable',
          onUpdated: 'writable',
          onWatcherCleanup: 'writable',
          provide: 'writable',
          reactive: 'writable',
          readonly: 'writable',
          ref: 'writable',
          resolveComponent: 'writable',
          shallowReactive: 'writable',
          shallowReadonly: 'writable',
          shallowRef: 'writable',
          toRaw: 'writable',
          toRef: 'writable',
          toRefs: 'writable',
          toValue: 'writable',
          triggerRef: 'writable',
          unref: 'writable',
          useAttrs: 'writable',
          useCssModule: 'writable',
          useCssVars: 'writable',
          useId: 'writable',
          useModel: 'writable',
          useSlots: 'writable',
          useTemplateRef: 'writable',
          watch: 'writable',
          watchEffect: 'writable',
          watchPostEffect: 'writable',
          watchSyncEffect: 'writable'
        }
      },
      {
        files: ['**/*.{js,jsx,ts,tsx}'],
        plugins: ['react'],
        rules: {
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
          'react/only-export-components': 'off',
          'unicorn/no-anonymous-default-export': 'error'
        }
      },
      {
        files: ['**/*.{test,spec}.{js,ts,jsx,tsx}'],
        rules: {
          'vitest/expect-expect': 'error',
          'vitest/no-conditional-expect': 'error',
          'vitest/no-disabled-tests': 'warn',
          'vitest/no-focused-tests': 'error',
          'vitest/no-commented-out-tests': 'error',
          'vitest/no-identical-title': 'error',
          'vitest/no-import-node-test': 'error',
          'vitest/no-interpolation-in-snapshots': 'error',
          'vitest/no-mocks-import': 'error',
          'vitest/no-standalone-expect': 'error',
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
      {
        files: [
          'apps/vue-web-ui-demo/src/**/*.{js,ts,jsx,tsx,vue}',
          'apps/react-web-ui-demo/src/**/*.{js,ts,jsx,tsx,vue}',
          'apps/dev-kit-demo/src/**/*.{js,ts,jsx,tsx,vue}',
          'apps/interweave/frontend/src/**/*.{js,ts,jsx,tsx,vue}'
        ],
        excludeFiles: [
          '**/*.{test,spec}.{js,ts,jsx,tsx}',
          // codeblock-sandbox 的 iframe 运行时入口需要向沙箱全量注册 web-ui 自定义元素。
          'apps/dev-kit-demo/src/sandbox-client.ts'
        ],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: [
                {
                  name: '@greypan/web-ui',
                  allowTypeImports: true,
                  message:
                    '禁止从 @greypan/web-ui 根入口做值导入或副作用导入（会触发全量组件注册），请改用 @greypan/web-ui/components/* 子路径；仅 import type 允许从根入口导入。'
                }
              ]
            }
          ]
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
      // 是围栏原文的逐字节副本，格式化会破坏它与页面 `<pre>` 的一致性。都只收窄到两个 demo 的 output。
      'apps/*/src/generated/**',
      '**/.agents/skills/**', // skill 软链面（第三方与仓库自编写）不参与格式检查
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
    silent: isVerbose ? false : 'passed-only'
  }
} satisfies UserConfig
