# string

[English](./string.md) | 简体中文

字符串辅助工具，提供文件名扩展名提取等能力。

## 示例

### 提取文件扩展名

```ts sandbox
import { getFileExtension } from '@greypan/js-kit'

// --- 1. 核心 API 用法 ---
function resolveExt(filename: string): string {
  return getFileExtension(filename)
}

// --- 2. 沙箱交互 DOM ---
const input = Object.assign(document.createElement('web-ui-input'), {
  value: 'archive.tar.gz',
  placeholder: '文件名',
  clearable: true
})
const output = document.createElement('pre')

function render() {
  try {
    output.textContent = `ext => "${resolveExt(input.value)}"`
  } catch (e) {
    output.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`
  }
}

input.addEventListener('input', render)
render()
document.body.append('filename: ', input, output)
```

## API

| 函数               | 签名                           | 说明                                                                                                                                                                                     |
| ------------------ | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getFileExtension` | `(filename: string) => string` | 返回小写且不含前导点号的文件扩展名；输入为空或非字符串时抛出 `'Filename is invalid.'`，无有效扩展名时（如 `'README'`、`'.gitignore'`、`'report.'`）抛出 `'Filename has no extension.'`。 |
