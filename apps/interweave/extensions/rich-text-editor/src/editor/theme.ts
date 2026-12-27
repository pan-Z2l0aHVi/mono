import type { EditorThemeClasses } from 'lexical'

export const richTextEditorTheme: EditorThemeClasses = {
  root: 'iw-rte-root',
  paragraph: 'iw-rte-paragraph',
  quote: 'iw-rte-quote',
  heading: {
    h1: 'iw-rte-h1',
    h2: 'iw-rte-h2',
    h3: 'iw-rte-h3',
    h4: 'iw-rte-h4',
    h5: 'iw-rte-h5',
    h6: 'iw-rte-h6'
  },
  list: {
    nested: {
      listitem: 'iw-rte-nested-listitem'
    },
    ol: 'iw-rte-ol',
    ul: 'iw-rte-ul',
    listitem: 'iw-rte-listitem',
    listitemChecked: 'iw-rte-listitem-checked',
    listitemUnchecked: 'iw-rte-listitem-unchecked',
    checklist: 'iw-rte-checklist'
  },
  link: 'iw-rte-link',
  text: {
    bold: 'iw-rte-text-bold',
    italic: 'iw-rte-text-italic',
    strikethrough: 'iw-rte-text-strikethrough',
    underline: 'iw-rte-text-underline',
    underlineStrikethrough: 'iw-rte-text-underline-strikethrough',
    code: 'iw-rte-text-code'
  },
  code: 'iw-rte-code-block',
  table: 'iw-rte-table',
  tableRow: 'iw-rte-table-row',
  tableCell: 'iw-rte-table-cell',
  tableCellHeader: 'iw-rte-table-cell-header',
  tableCellSelected: 'iw-rte-table-cell-selected',
  hr: 'iw-rte-hr'
}
