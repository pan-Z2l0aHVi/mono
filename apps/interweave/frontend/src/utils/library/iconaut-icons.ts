// 独立按需模块：仅在空态实际渲染时加载，避免热路径在 dev/Vitest 冷态拉入整份 iconaut 图标集；生产构建按使用导出裁剪。
import { iconautRssDuotone, iconautTagsDuotone } from '@greypan/icons/iconaut'

export { iconautRssDuotone, iconautTagsDuotone }
