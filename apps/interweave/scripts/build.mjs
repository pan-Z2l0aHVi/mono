// 平台分发构建脚本（开发者默认路径）：
// - macOS：编译宿主原生二进制并打成 `.app` bundle
// - Windows：编译 Windows EXE
// - Linux：编译宿主原生 ELF 二进制（需 GTK4 / WebKitGTK 6.0 开发库，缺失直接报错）
//
// 两条事实决定了这个默认形状，并由 .github/scripts/lib/workflow-topology.test.mjs 断言钉住：
//
// 1. 只做宿主平台。`build:windows` 在 darwin/linux 上是交叉编译，而 `wails-verify.yml` / `wails-release.yml`
//    矩阵在对应 OS runner 上直接调子脚本（`build:macos` / `build:windows` / `build:linux`）。
// 2. 默认不做分发打包。`.dmg` / `.deb` 仅由矩阵或显式 `build:macos` / `build:linux` 触发；本地启动
//    用 `.app` 或原生 ELF 二进制即可。
//
// `ci.yml` 的 Build 使用 `--filter=!@greypan/interweave` 跳过此聚合脚本，桌面原生编译由
// `wails-verify.yml`（macOS / Windows / Linux 矩阵）独立覆盖。
import { spawnSync } from 'node:child_process'

const scripts =
  process.platform === 'darwin'
    ? ['build:macos:app']
    : process.platform === 'win32'
      ? ['build:windows']
      : ['build:linux:bin']

const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'

// turbo 已经构建过 frontend/dist 时，原生（darwin/windows/linux）Taskfile 里的 build:frontend 不必再 bundle 一遍。
// TURBO_HASH 是 turbo 注入的环境变量；共享 Taskfile 里的 dist/index.html 兜底负责确认产物还在。
const env = process.env.TURBO_HASH ? { ...process.env, SKIP_FRONTEND: '1' } : process.env

for (const script of scripts) {
  const result = spawnSync(pnpm, ['run', script], { stdio: 'inherit', env })

  if (result.error) {
    throw result.error
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}
