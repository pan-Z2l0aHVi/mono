# date

[English](./date.md) | 简体中文

时间戳归一化与中英文 12 小时制相对时间格式化工具。

## 示例

### 格式化相对时间与归一化时间戳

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

| 导出                                      | 签名 / 类型                                                              | 说明                                                                                                                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `timestampMilliseconds(timestamp)`        | `(timestamp: number) => number`                                          | 接受 Unix 秒（`Math.abs(timestamp) < 1e11`）或毫秒时间戳，统一归一为毫秒时间戳。                                                                                                                              |
| `formatRelativeTime(timestamp, options?)` | `(timestamp: number, options?: FormatRelativeTimeOptions) => string`     | 将 Unix 秒或毫秒时间戳格式化为 12 小时制相对时间（`今天`/`昨天`/`前天` 或 `Today`/`Yesterday`/`Two days ago`），更早或未来日期格式化为 `YYYY-MM-DD`，非有限值或 `<= 0` 返回 `'未知时间'` / `'Unknown time'`。 |
| `FormatRelativeTimeOptions`               | `{ locale?: RelativeTimeLocale \| (string & {}); now?: Date \| number }` | `locale` 支持 `'zh'` / `'en'` 及常见 BCP-47 前缀（如 `'zh-CN'`、`'en-US'`），默认 `'zh'`；`now` 指定基准当前时间（支持 `Date`、Unix 秒或毫秒），默认取系统当前时间。                                          |
| `RelativeTimeLocale`                      | `'zh' \| 'en'`                                                           | `formatRelativeTime` 支持的输出语言类型。                                                                                                                                                                     |
