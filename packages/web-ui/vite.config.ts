import { resolve } from 'node:path'

import { testPorts } from '@greypan/monorepo-kit/vite'
import { defineConfig } from 'vite-plus'
import { playwright } from 'vite-plus/test/browser-playwright'

import { generateIcons } from './scripts/generate-icons'

const isCI = !['', '0', 'false'].includes(process.env.CI ?? '')
const isVerbose = isCI || Boolean(process.env.MONO_VERBOSE_LOGS)

export default defineConfig({
  resolve: {
    tsconfigPaths: true
  },
  optimizeDeps: {
    // 浏览器测试的 4 个 project 不经统一入口加载，冷缓存下容易在用例中途发现依赖并触发 Vite
    // re-optimize + reload；这里显式列出运行时、框架适配测试与 Playwright 上下文依赖。
    include: [
      'lit',
      'lit/decorators.js',
      'lit/directives/class-map.js',
      'lit/directives/if-defined.js',
      'lit/directives/repeat.js',
      'lit/directives/style-map.js',
      'lit/directives/unsafe-svg.js',
      '@floating-ui/dom',
      '@lit/context',
      'react',
      'react-dom/client',
      'vue/dist/vue.esm-bundler.js',
      '@total-typescript/shoehorn',
      'vite-plus/test/browser-playwright/context',
      'axe-core'
    ]
  },
  // 四个 browser project 同时跑，各自占一段端口；host 与 strictPort 由 testPorts() 一起给出，
  // 端口分配与偏移的规则见 docs/agents/build.md 的「浏览器测试端口与本地 HTTPS」。
  plugins: [
    testPorts({ project: 'web-ui', testName: 'browser' }),
    testPorts({ project: 'web-ui-reduced-motion', testName: 'browser-reduced-motion' }),
    testPorts({ project: 'web-ui-touch', testName: 'browser-touch' }),
    testPorts({ project: 'web-ui-forced-colors', testName: 'browser-forced-colors' })
  ],
  pack: {
    logLevel: isVerbose ? 'info' : 'warn',
    report: isVerbose,
    entry: {
      'components/index': resolve(import.meta.dirname, 'src/components/index.ts'),
      'classes/style': resolve(import.meta.dirname, 'src/classes/style.css'),
      'icons/index': resolve(import.meta.dirname, 'src/icons/index.ts'),
      'vite/index': resolve(import.meta.dirname, 'src/vite/index.ts'),
      // `./types/*` 是对外类型入口，这些文件不在 JS 图里，必须显式列为入口才会产出 `.d.ts`。
      'types/iconify': resolve(import.meta.dirname, 'src/types/iconify.ts'),
      'types/react': resolve(import.meta.dirname, 'src/types/react.ts'),
      'types/utils': resolve(import.meta.dirname, 'src/types/utils.ts'),
      'types/vue': resolve(import.meta.dirname, 'src/types/vue.ts')
    },
    // 产物保持与源码树一一对应：`./components/*` 这类通配导出依赖这个目录结构。
    // 关闭构建期 treeshake，避免 `package.json` 仅声明 `./dist/**` 的 `sideEffects` 时，
    // Rolldown 在 unbundle 模式下把纯 re-export barrel（如 `components/toast/index.ts`）折叠掉。
    unbundle: true,
    treeshake: false,
    root: resolve(import.meta.dirname, 'src'),
    platform: 'browser',
    // `platform: 'browser'` 已经让默认值等于 `false`，这里仍然显式写出：扩展名是 exports
    // 契约的一部分，不该由一个只在平台语义上顺带成立的默认值决定。
    fixedExtension: false,
    // 与 package.json 的 `browserslist` 同一组下限。顶层 target 同时驱动 JS 语法降级和
    // CSS 的 lightningcss 前缀/特性降级，`classes/style.css` 因此与 Vite 管线逐字节一致。
    target: ['chrome111', 'edge111', 'safari16.4', 'ios16.4', 'firefox128'],
    css: {
      minify: true
    },
    // 本地保留 sourcemap 方便调试，CI 发布产物同步关闭 JS 与声明映射，
    // 避免 npm tarball 携带大体积 `.map` 及指向未打包 `../../src/` 的悬空引用。
    sourcemap: !isCI,
    dts: {
      sourcemap: !isCI
    },
    tsconfig: './tsconfig.app.json',
    deps: {
      // `types/iconify.ts` 只是 `export type *`，打包会让 rolldown 把依赖里的
      // `@iconify/types` 声明文件按 node_modules 路径写进产物。
      neverBundle: ['@iconify/types']
    },
    plugins: [
      {
        name: 'generate-icons',
        async buildStart() {
          const count = await generateIcons(import.meta.dirname)
          this.info(`generated ${count} icons`)
        }
      }
    ]
  },
  test: {
    reporters: isVerbose ? ['default'] : ['agent'],
    silent: isVerbose ? false : 'passed-only',
    // CI 以 turbo --concurrency=2 跑在 4 vCPU 上；限制单包 worker 上限为 2（2 × 2 = 4），
    // 避免多 project 并发 Chromium + jsdom 把宿主 CPU 过载，拉长定时与 IPC 延迟。
    maxWorkers: isCI ? 2 : undefined,
    // browser runtime 没有 process.env；顶层 test.env 经 extends: true 透传到全部 project 的
    // import.meta.env，供需要在 CI 区分环境的 spec 统一读取。
    env: { CI: isCI ? 'true' : '' },
    // 仓库把测试证据路径固定为 `.vitest-attachments`（`.gitignore` 与 docs/agents
    // 登记的就是它）；Vitest 5 的默认目录是 `.vitest/attachments`，这里显式钉住。
    attachmentsDir: '.vitest-attachments',
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.node.spec.ts']
        }
      },
      {
        extends: true,
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          setupFiles: ['./src/__tests__/setup.ts'],
          include: ['src/**/*.spec.ts'],
          exclude: ['src/**/*.browser.spec.ts', 'src/**/*.node.spec.ts']
        }
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include: ['src/**/*.browser.spec.ts'],
          /*
           * 会改页面级输入能力的 spec 不与其他文件同页：`Emulation.setTouchEmulationEnabled`
           * 与 `Emulation.setEmulatedMedia` 会翻转整个页面的 `hover` / `pointer` 媒体查询，
           * 并行文件里的 CSS hover 断言会读到 `hover: none` 而偶发失败。它们单独成 project，
           * 拿到自己的页面；其余 hover 断言照常并行。
           */
          exclude: [
            'src/**/reduced-motion.browser.spec.ts',
            'src/**/forced-colors.browser.spec.ts',
            'src/components/context-menu/__tests__/long-press.browser.spec.ts',
            'src/components/toast/__tests__/toast-mobile.browser.spec.ts',
            'src/assets/__tests__/scrollbar-mobile.browser.spec.ts'
          ],
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: true,
            provider: playwright({
              launchOptions: {
                // 逐像素比对要求文本光栅化跨平台可复现：文本进入合成层后会丢掉 LCD
                // 子像素 AA（编辑层的 textarea 就会），与主层文本产生平台相关的边缘差，
                // CI 上曾表现为两层 5365 像素、最大通道差 102 的错位。强制灰度 AA 让
                // 两层一致；Chromium 自己的表单控件跨平台像素测试
                // （content/browser/form_controls_browsertest.cc）采用同样处理。
                args: ['--disable-lcd-text']
              }
            }),
            instances: [{ browser: 'chromium' }]
          }
        }
      },
      {
        extends: true,
        test: {
          // 输入能力仿真（触屏 / hover: none）只在这里跑，见 browser project 的 exclude 说明。
          name: 'browser-touch',
          include: [
            'src/assets/__tests__/scrollbar-mobile.browser.spec.ts',
            'src/components/context-menu/__tests__/long-press.browser.spec.ts',
            'src/components/toast/__tests__/toast-mobile.browser.spec.ts'
          ],
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: true,
            provider: playwright({ launchOptions: { args: ['--disable-lcd-text'] } }),
            instances: [{ browser: 'chromium' }]
          }
        }
      },
      {
        extends: true,
        test: {
          name: 'browser-reduced-motion',
          include: ['src/**/reduced-motion.browser.spec.ts'],
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: true,
            provider: playwright({ contextOptions: { reducedMotion: 'reduce' } }),
            instances: [{ browser: 'chromium' }]
          }
        }
      },
      {
        extends: true,
        test: {
          name: 'browser-forced-colors',
          include: ['src/**/forced-colors.browser.spec.ts'],
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: true,
            provider: playwright({ contextOptions: { forcedColors: 'active' } }),
            instances: [{ browser: 'chromium' }]
          }
        }
      }
    ]
  },
  // 测试与 dev server 仍走 Vite 的 CSS 管线（组件 `?inline` 样式在测试里要用同一套转换）。
  css: {
    transformer: 'lightningcss'
  }
})
