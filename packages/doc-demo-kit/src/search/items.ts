import type { NavSection } from '../nav'

export interface SearchItem {
  path: string
  zh: string
  en: string
  keywords?: string
}

/** 将任意导航树展平为搜索索引条目。 */
export function createNavSearchItems<Id extends string>(sections: readonly NavSection<Id>[]): SearchItem[] {
  return sections.flatMap(section =>
    section.items.map(item => ({
      path: item.path,
      zh: item.label,
      en: item.label,
      keywords: item.zhName
    }))
  )
}

/** 搜索导航项目；空查询不产生结果。支持传入平铺 `items` 与可选导航树 `sections`。 */
export function searchNavigation<Id extends string = never>(
  query: string,
  items: readonly SearchItem[],
  sections?: readonly NavSection<Id>[]
): SearchItem[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return []
  const corpus = sections ? [...items, ...createNavSearchItems(sections)] : items
  return corpus.filter(item =>
    [item.zh, item.en, item.keywords].some(value => value?.toLocaleLowerCase().includes(needle))
  )
}
