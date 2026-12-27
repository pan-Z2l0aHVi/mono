/** 将底层错误保留在日志中，只向用户展示可理解的原因。 */
export function userMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message.trim() : typeof error === 'string' ? error.trim() : ''
  if (/candidate changed since scan/i.test(message)) return '文件在扫描后发生变化，请重新查找'
  if (/candidate unavailable/i.test(message)) return '文件已不存在或无法访问，请重新查找'
  if (/source is no longer an unavailable file/i.test(message)) return '资源状态已改变，请重新查找'
  if (/file does not exist or is not readable/i.test(message)) return '所选本地文件不存在或无法读取'
  if (/source location already exists on this resource/i.test(message)) return '该资源已包含相同的来源位置'
  if (/source has no location/i.test(message)) return '当前来源地址为空，请先更换资源'
  if (/location already exists on resource/i.test(message)) return '该位置已被资源库中的其他资源占用'
  if (/protected tag/i.test(message)) return '该标签受 RSS 订阅保护，不可修改或移除'
  if (/rss feed already (?:exists|subscribed)/i.test(message)) return '该 RSS 订阅地址已存在'
  if (/locked by another rss subscription|rss tag already in use/i.test(message))
    return '该标签已被其他 RSS 订阅占用，请更换标签名称'
  if (/[\u4e00-\u9fff]/.test(message) && !/\b(?:URL|HTTP|Source|Resource|token)\b/i.test(message)) return message
  if (message) console.error('操作未完成', error)
  return fallback
}
