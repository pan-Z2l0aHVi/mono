import { formatRelativeTime, timestampMilliseconds, type FormatRelativeTimeOptions } from '@greypan/js-kit'

const ms: number = timestampMilliseconds(1_710_000_000) // 1710000000000
const now = new Date(2026, 2, 15, 16, 0)
const options: FormatRelativeTimeOptions = { locale: 'en-US', now }

const today = formatRelativeTime(new Date(2026, 2, 15, 15, 31).getTime(), options) // 'Today at 3:31 PM'
const yesterday = formatRelativeTime(new Date(2026, 2, 14, 9, 5).getTime(), { locale: 'zh-CN', now }) // '昨天上午 9:05'
const older = formatRelativeTime(new Date(2026, 2, 10, 8, 0).getTime(), options) // '2026-03-10'

console.log(ms, today, yesterday, older)
