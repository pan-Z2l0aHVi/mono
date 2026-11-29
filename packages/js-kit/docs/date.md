# date

English | [简体中文](./date.CN.md)

Timestamp normalization and 12-hour relative time formatting with English and Chinese locales.

## Examples

### Format relative time and normalize timestamps

```ts
import { formatRelativeTime, timestampMilliseconds, type FormatRelativeTimeOptions } from '@greypan/js-kit'

const ms: number = timestampMilliseconds(1_710_000_000) // 1710000000000
const now = new Date(2026, 2, 15, 16, 0)
const options: FormatRelativeTimeOptions = { locale: 'en-US', now }

const today = formatRelativeTime(new Date(2026, 2, 15, 15, 31).getTime(), options) // 'Today at 3:31 PM'
const yesterday = formatRelativeTime(new Date(2026, 2, 14, 9, 5).getTime(), { locale: 'zh-CN', now }) // '昨天上午 9:05'
const older = formatRelativeTime(new Date(2026, 2, 10, 8, 0).getTime(), options) // '2026-03-10'

console.log(ms, today, yesterday, older)
```

```js
import { formatRelativeTime, timestampMilliseconds } from '@greypan/js-kit'

const ms = timestampMilliseconds(1_710_000_000) // 1710000000000
const now = new Date(2026, 2, 15, 16, 0)

const today = formatRelativeTime(new Date(2026, 2, 15, 15, 31).getTime(), { locale: 'en-US', now })
const yesterday = formatRelativeTime(new Date(2026, 2, 14, 9, 5).getTime(), { locale: 'zh-CN', now })
const older = formatRelativeTime(new Date(2026, 2, 10, 8, 0).getTime(), { locale: 'en-US', now })

console.log(ms, today, yesterday, older)
```

## API

| Export                                    | Signature / Type                                                         | Description                                                                                                                                                                                                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `timestampMilliseconds(timestamp)`        | `(timestamp: number) => number`                                          | Normalizes a Unix timestamp in seconds (`Math.abs(timestamp) < 1e11`) or milliseconds into milliseconds.                                                                                                                                                                        |
| `formatRelativeTime(timestamp, options?)` | `(timestamp: number, options?: FormatRelativeTimeOptions) => string`     | Formats a Unix second/millisecond timestamp as 12-hour relative time (`Today` / `Yesterday` / `Two days ago` or `今天` / `昨天` / `前天`), falls back to `YYYY-MM-DD` for earlier or future dates, and returns `'Unknown time'` / `'未知时间'` for non-finite or `<= 0` inputs. |
| `FormatRelativeTimeOptions`               | `{ locale?: RelativeTimeLocale \| (string & {}); now?: Date \| number }` | `locale` accepts `'zh'` / `'en'` or BCP-47 tags such as `'zh-CN'` / `'en-US'` (defaults to `'zh'`); `now` sets the reference time (`Date`, Unix seconds, or milliseconds; defaults to current time).                                                                            |
| `RelativeTimeLocale`                      | `'zh' \| 'en'`                                                           | Supported output locales for `formatRelativeTime`.                                                                                                                                                                                                                              |
