# Interweave Digits 数字字体子集

- 上游：JetBrains Mono variable（`JetBrains/JetBrainsMono` `master` commit `19371302b95d218af43299bce79ddbddd0bc364d`，`fonts/variable/JetBrainsMono[wght].ttf`，sha256 `3cfafa86e28b87184d592fef82846e8c10cb48653c62efcda34f082da225ec34`）。
- 许可：SIL Open Font License 1.1，正文（去除行尾空白）随应用发行物分发在 `public/licenses/JetBrainsMono-OFL.txt`（构建后位于 `dist/licenses/JetBrainsMono-OFL.txt`）。
- 产物：`../../../public/fonts/interweave-digits.woff2`（sha256 `da25e345f34dde4ed1d6b53a5e21fc90396a37dc3a44e9cc0633acbaaaa7da5f`，3,592 bytes；构建后位于 `dist/fonts/interweave-digits.woff2`），仅含 ASCII 数字与数值标点/符号，保留 `wght 100–800` 可变轴，并移除 GSUB/GPOS/GDEF 与全部 layout features（禁止 `calt` 等连字改写 `//`、`--`、`...` 等普通文案/URL 标点）。
- 垂直指标：子集字形边界为 `yMin=-160`、`yMax=830`；`build.py` 将 hhea/OS/2 指标统一收紧为 ascent `900`、descent `-200`，避免混合文本的 `line-height: normal` 被数字回退字体撑高，且不依赖 Safari 16.4 不支持的 CSS metric override（应用全局使用显式行高 `1.5`/`text-*`；Firefox 下纯数字 `line-height: normal` 会按 1.1em 收缩，属已知边界）。
- 重生方式（从本目录运行；固定工具版本，`-I` 隔离运行；`recalcTimestamp = False` 保证字节级可复现）：

  ```bash
  uv run --with fonttools==4.69.1 --with brotli==1.2.1 python -I build.py \
    /path/to/JetBrainsMono-wght.ttf ../../../public/fonts/interweave-digits.woff2
  ```

- 对应的 `@font-face`、`unicode-range` 与全局字体栈见 `src/assets/global.css`。
