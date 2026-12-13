let segmenter: Intl.Segmenter | undefined

/**
 * 每个字素簇的 UTF-16 结束偏移（升序，不含 0），末项恒等于 `text.length`。
 *
 * `Intl.Segmenter` 的构造不便宜，单例复用。目标浏览器（见 package.json 的 browserslist）
 * 与本地 node 测试环境都自带它，因此不写按码点切的退化分支——那会在部分环境里悄悄改变
 * 切分口径，而这正是本模块唯一的正确性来源。
 */
export function clusterEnds(text: string): number[] {
  if (text === '') return []

  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })

  const ends: number[] = []
  for (const { index, segment } of segmenter.segment(text)) ends.push(index + segment.length)
  return ends
}
