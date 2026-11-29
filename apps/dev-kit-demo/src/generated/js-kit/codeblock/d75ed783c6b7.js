import { formatRelativeTime, timestampMilliseconds } from '@greypan/js-kit'

const ms = timestampMilliseconds(1_710_000_000) // 1710000000000
const now = new Date(2026, 2, 15, 16, 0)

const today = formatRelativeTime(new Date(2026, 2, 15, 15, 31).getTime(), { locale: 'en-US', now })
const yesterday = formatRelativeTime(new Date(2026, 2, 14, 9, 5).getTime(), { locale: 'zh-CN', now })
const older = formatRelativeTime(new Date(2026, 2, 10, 8, 0).getTime(), { locale: 'en-US', now })

console.log(ms, today, yesterday, older)
