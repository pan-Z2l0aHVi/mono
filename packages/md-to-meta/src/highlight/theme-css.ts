import {
  LINE_NUMBER_CLASS,
  MDM_CODE_CLASS,
  MDM_HEADING_CLASS,
  MDM_MARKDOWN_CLASS,
  MDM_MARKDOWN_SECONDARY_CLASS,
  MDM_TABLE_WRAP_CLASS
} from '../contract'

/**
 * 代码块取色与 Markdown 正文版式。shiki 的 `defaultColor: false` 把颜色写成
 * `--shiki-light` / `--shiki-dark` 变量落在每个 token 上，这里决定当前外观取哪一边；
 * 深色判定跟着配置里的 `darkSelector` 走，所以切换外观不需要重新生成高亮 HTML。
 *
 * 代码块外框（圆角、底色、内边距、滚动、字号）留给宿主，所以 `.mdm-code` 把 shiki
 * 自带的 `<pre>` 版式复位成「继承外面那一层」。正文的 `.mdm-markdown` / `.mdm-heading`
 * 在这里统一收口：取值跟随 Notion 的默认阅读版式，所有宿主页面都经 `virtual:mdm-theme.css`
 * 拿到同一套标签、间距、字号与颜色，宿主只负责挂 class。
 *
 * 顺序按 stylelint 的 `no-descending-specificity` 排：先低比重的复位与浅色取色，再正文版式，
 * 最后是带 `darkSelector` 前缀的深色覆盖。深色规则比重更高，必须收在末尾。
 */
export function renderCss(darkSelector?: string): string {
  const dark = darkSelector
    ? `
${darkSelector} .${MDM_CODE_CLASS},
${darkSelector} .${MDM_CODE_CLASS} span {
  color: var(--shiki-dark);
}

/*
 * 行号槽的压暗要在深色档再写一遍：上面那条深色取色规则是 darkSelector + .mdm-code + span，
 * 与 .mdm-code + .line-number 同为两个类位却多带一个元素，比重更高，不补这一条，深色下行号会被
 * 刷成正文满色——档位差异就只剩浅色有了。
 */
${darkSelector} .${MDM_CODE_CLASS} .${LINE_NUMBER_CLASS} {
  color: color-mix(in srgb, currentcolor 45%, transparent);
}

${darkSelector} .${MDM_MARKDOWN_CLASS},
${darkSelector} .${MDM_HEADING_CLASS} {
  color: var(--wui-color-text, #dcdce0);
}

${darkSelector} .${MDM_MARKDOWN_SECONDARY_CLASS} {
  color: var(--wui-color-text-secondary, #98989f);
}

${darkSelector} .${MDM_MARKDOWN_CLASS} :not(pre) > code {
  color: var(--mdm-code-color, #ff7369);
  background-color: var(--wui-color-surface-control, #3a3a3e);
}

${darkSelector} .${MDM_MARKDOWN_CLASS} a {
  color: var(--wui-color-accent-text, color-mix(in srgb, var(--wui-color-accent, #0a84ff) 75%, white));
  text-decoration-color: currentcolor;
}

${darkSelector} .${MDM_MARKDOWN_CLASS} hr {
  border-top-color: var(--wui-color-border, rgb(255 255 255 / 0.11));
}

${darkSelector} .${MDM_MARKDOWN_CLASS} pre:not(.${MDM_CODE_CLASS}) {
  background-color: var(--wui-color-surface-raised, #303034);
}

${darkSelector} .${MDM_MARKDOWN_CLASS} th,
${darkSelector} .${MDM_MARKDOWN_CLASS} td {
  border-color: var(--wui-color-border, rgb(255 255 255 / 0.11));
}

${darkSelector} .${MDM_MARKDOWN_CLASS} th {
  background-color: var(--wui-color-surface-raised, #303034);
}
`
    : ''
  return `/* 本文件由 @greypan/md-to-meta 生成，请勿手动编辑。 */

/*
 * shiki 产出的是自带版式的 <pre>（等宽、margin、背景都在它自己的 style 里），
 * 而代码块的外框由宿主提供。这里把前者复位成继承，
 * 否则同一块代码会出现两层边框与两套字号。
 */
.${MDM_CODE_CLASS} {
  margin: 0;
  font: inherit;
  background: transparent;
}

/*
 * shiki 的 defaultColor: false 把颜色输出成 CSS 变量，浅色取 --shiki-light、深色取 --shiki-dark。
 * 深色判定跟着宿主的外观源走，所以切换外观不需要重新生成高亮 HTML。
 */
.${MDM_CODE_CLASS},
.${MDM_CODE_CLASS} span {
  color: var(--shiki-light);
}

/*
 * 行号槽：shiki 的 render-line-number 在生成期把它写在每一行最前面。这里把它摆成右对齐栏，
 * 并取比正文暗一档的颜色——currentColor 混透明，所以它跟着上面的取色走，深色档另有同一条规则
 * （见文件末尾，比重压过深色取色那条）。
 * 宽按三位数字预留（ch 就是这一栏所用等宽字体的一个数字宽）：语料里最长的示例也只有几十行，
 * 四位数行号不会发生，多留的宽度只会把代码往右推。
 * user-select: none 让鼠标划过选代码时不顺手把行号圈进选区。复制按钮不归这里管：它读的是 DOM 文本，
 * 要自己摘掉这一槽。
 */
.${MDM_CODE_CLASS} .${LINE_NUMBER_CLASS} {
  user-select: none;

  display: inline-block;

  width: 3ch;
  margin-inline-end: 2ch;

  color: color-mix(in srgb, currentcolor 45%, transparent);
  text-align: end;
}

/*
 * Markdown 正文版式：默认值取自 Notion 的阅读页——系统 UI 字体、
 * #37352f 主文字、85% 行内代码。正文字号不抄 Notion 写死的 16px，表格更不单独声明一档
 * 字号（跟着正文继承），两者都跟随宿主的正文 token（--mdm-font-size），
 * 页面才不会正文比组件里的文字还大；脱离主题单独引用时回落到 14px。
 * 容器挂 .mdm-markdown、标题挂 .mdm-heading；说明这类次要正文再加 .mdm-markdown-secondary。
 */
.${MDM_MARKDOWN_CLASS} {
  font-family:
    ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, 'Apple Color Emoji', Arial, sans-serif,
    'Segoe UI Emoji', 'Segoe UI Symbol';
  font-size: var(--mdm-font-size, 14px);
  line-height: 1.5;
  color: var(--wui-color-text, #1b1b20);
  overflow-wrap: break-word;
}

.${MDM_MARKDOWN_CLASS} > :first-child {
  margin-top: 0;
}

.${MDM_MARKDOWN_CLASS} > :last-child {
  margin-bottom: 0;
}

.${MDM_MARKDOWN_CLASS} p {
  margin: 8px 0;
  text-wrap: pretty;
}

.${MDM_MARKDOWN_CLASS} ul,
.${MDM_MARKDOWN_CLASS} ol {
  margin: 8px 0;
  padding-left: 24px;
}

.${MDM_MARKDOWN_CLASS} ul {
  list-style: disc;
}

.${MDM_MARKDOWN_CLASS} ol {
  list-style: decimal;
}

.${MDM_MARKDOWN_CLASS} li {
  margin: 2px 0;
}

.${MDM_MARKDOWN_CLASS} li > p {
  margin: 0;
}

.${MDM_MARKDOWN_CLASS} li > ul,
.${MDM_MARKDOWN_CLASS} li > ol {
  margin: 2px 0;
}

.${MDM_MARKDOWN_CLASS} strong {
  font-weight: 600;
}

.${MDM_MARKDOWN_CLASS} :not(pre) > code {
  padding: 0.2em 0.4em;
  border-radius: 3px;

  font-family: SFMono-Regular, menlo, consolas, 'Liberation Mono', courier, monospace;
  font-size: 85%;
  color: var(--mdm-code-color, #eb5757);

  background-color: var(--wui-color-surface-control, #eeeef3);
}

.${MDM_MARKDOWN_CLASS} a {
  color: var(--wui-color-accent, #0066cc);
  text-decoration: underline;
  text-decoration-color: currentcolor;
  text-underline-offset: 2px;
}

.${MDM_MARKDOWN_CLASS} blockquote {
  margin: 8px 0;
  padding-left: 14px;
  border-left: 3px solid currentcolor;
  text-wrap: pretty;
}

.${MDM_MARKDOWN_CLASS} hr {
  margin: 16px 0;
  border: 0;
  border-top: 1px solid var(--wui-color-border, rgb(27 27 48 / 0.1));
}

.${MDM_MARKDOWN_CLASS} img {
  max-width: 100%;
  height: auto;
}

/*
 * 只有正文里的裸 pre 才按阅读版式排；围栏的 pre 带 mdm-code，外框、字号、底色与滚动都归
 * 宿主的代码卡。.mdm-markdown pre 比 .mdm-code 多一个元素位，不把它排除，正文的内边距、
 * 85% 字号与底色就会压过 .mdm-code 的复位，在代码卡里再叠一层灰底和小字。
 */
.${MDM_MARKDOWN_CLASS} pre:not(.${MDM_CODE_CLASS}) {
  overflow-x: auto;

  margin: 8px 0;
  padding: 12px 16px;
  border-radius: 4px;

  font-family: SFMono-Regular, menlo, consolas, 'Liberation Mono', courier, monospace;
  font-size: 85%;
  line-height: 1.5;

  background-color: var(--wui-color-surface-raised, #f2f2f7);
}

.${MDM_MARKDOWN_CLASS} pre code {
  padding: 0;
  font: inherit;
  color: inherit;
  background-color: transparent;
}

.${MDM_MARKDOWN_CLASS} .${MDM_TABLE_WRAP_CLASS} {
  overflow-x: auto;
  max-width: 100%;
  margin: 8px 0;
}

.${MDM_TABLE_WRAP_CLASS}:focus-visible {
  outline: 2px solid var(--wui-color-accent, #0088fe);
  outline-offset: 2px;
}

.${MDM_MARKDOWN_CLASS} table {
  border-spacing: 0;
  border-collapse: collapse;
  width: 100%;
  margin: 8px 0;
}

.${MDM_MARKDOWN_CLASS} .${MDM_TABLE_WRAP_CLASS} > table {
  margin: 0;
}

.${MDM_MARKDOWN_CLASS} th,
.${MDM_MARKDOWN_CLASS} td {
  padding: 7px 9px;
  border: 1px solid var(--wui-color-border, rgb(27 27 48 / 0.1));

  text-align: left;
  overflow-wrap: break-word;
  vertical-align: top;
}

.${MDM_MARKDOWN_CLASS} th {
  font-weight: 500;
  white-space: nowrap;
  background-color: var(--wui-color-surface-raised, #f2f2f7);
}

.${MDM_MARKDOWN_CLASS} td > code {
  white-space: normal;
  overflow-wrap: break-word;
}

.${MDM_MARKDOWN_SECONDARY_CLASS} {
  color: var(--wui-color-text-secondary, #6a6a70);
}

.${MDM_HEADING_CLASS} {
  margin: 0;
  font-weight: 600;
  color: var(--wui-color-text, #1b1b20);
  text-wrap: balance;
}

h1.${MDM_HEADING_CLASS} {
  font-size: 30px;
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: -0.01em;
}

h2.${MDM_HEADING_CLASS} {
  font-size: 24px;
  line-height: 1.3;
}

h3.${MDM_HEADING_CLASS} {
  font-size: 20px;
  line-height: 1.4;
}

h4.${MDM_HEADING_CLASS} {
  font-size: 18px;
  line-height: 1.4;
}
${dark}`
}
