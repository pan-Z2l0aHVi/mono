import { definePublicPackageLicenses } from '@greypan/monorepo-kit'

/**
 * 6 个公开 `@greypan/*` 包（`private !== true`）自身及其全部运行时传递依赖
 * （`dependencies`、已安装的 `optionalDependencies`、`bundledDependencies`）
 * 必须使用宽松开源许可证，阻断误引入 GPL/AGPL/LGPL/MPL/UNLICENSED 等不合规依赖。
 */
export const publicPackageLicenses = definePublicPackageLicenses({
  scopePrefix: '@greypan/',
  allowedLicenses: [
    'MIT',
    'ISC',
    'BSD-2-Clause',
    'BSD-3-Clause',
    '0BSD',
    'Apache-2.0',
    'BlueOak-1.0.0',
    'CC0-1.0',
    'Unlicense',
    'WTFPL',
    'Zlib',
    'Python-2.0'
  ],
  allowedExceptions: ['LLVM-exception'],
  allowedPackageExceptions: {}
})
