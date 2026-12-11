import {
  vscodeIconsFileTypeBun,
  vscodeIconsFileTypeLightPnpm,
  vscodeIconsFileTypeNpm,
  vscodeIconsFileTypeYarn
} from '@greypan/web-ui/icons'
import type { IconifyIcon } from '@iconify/types'

export const PACKAGE_MANAGER_ICONS: Readonly<Record<string, IconifyIcon>> = {
  npm: vscodeIconsFileTypeNpm,
  pnpm: vscodeIconsFileTypeLightPnpm,
  bun: vscodeIconsFileTypeBun,
  yarn: vscodeIconsFileTypeYarn
}
