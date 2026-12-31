# Interweave Digits 数字字体子集

- 上游：Geist Mono variable（`google/fonts` `ofl/geistmono/GeistMono[wght].ttf`，commit `d50d12f162efc7bde4ce60f64b03949c56c9f317`；上游 `vercel/geist-font` main `d07fbc10040381664adb11ca590ba9402ee1914c`；字体版本 1.701；原文件 sha256 `d00e590b8eb3a59acc329b2d044fd143ae935090b7da33199ebee27cc7de8196`）。
- 许可：SIL Open Font License 1.1（上游 `OFL.txt` 原文 sha256 `1781d2806a07d91c4edf4740b88449fab7d0eadad53f7c351b94cd4d4eb8c00f`，未声明 Reserved Font Name）；分发副本 `public/licenses/GeistMono-OFL.txt`（去除行尾空白，sha256 `f12f59163d92084b0473315ae4566cde0c1233d940ae464f5225a69c347cc691`），构建后位于 `dist/licenses/GeistMono-OFL.txt`。
- 产物：`../../../public/fonts/interweave-digits.woff2`（sha256 `f00f153d8e2a228922f26f4006bfa4cfeec45725e8e73be2db2fb64ba988a258`，3,980 bytes；构建后位于 `dist/fonts/interweave-digits.woff2`），仅含 ASCII 数字与数值标点/符号（24 码位，与 `unicode-range` 一致），保留 `wght 100–900` 可变轴与全部 name 记录（含 ID 0 版权、13 许可说明、14 许可 URL），并移除 GSUB/GPOS/GDEF/meta 与全部 layout features（禁止连字/上下文替换改写 `//`、`--`、`...` 等普通文案/URL 标点）。
- 垂直指标：子集字形边界为 `yMin=-162`、`yMax=750`；`build.py` 将 hhea/OS/2 指标统一收紧为 ascent `900`、descent `-200`，避免混合文本的 `line-height: normal` 被数字回退字体撑高，且不依赖 Safari 16.4 不支持的 CSS metric override（应用全局使用显式行高 `1.5`/`text-*`；Firefox 下纯数字 `line-height: normal` 会按 1.1em 收缩，属已知边界）。
- 重生方式（从本目录运行；固定工具版本，`-I` 隔离运行；`recalcTimestamp = False` 保证字节级可复现）：

  ```bash
  uv run --with fonttools==4.69.1 --with brotli==1.2.1 python -I build.py \
    /path/to/GeistMono-wght.ttf ../../../public/fonts/interweave-digits.woff2
  ```

- 对应的 `@font-face`、`unicode-range` 与全局字体栈见 `src/assets/global.css`。
