# string

[English](./string.md) | 简体中文

字符串辅助工具，提供文件名扩展名提取等能力。

## 示例

### 提取文件扩展名

```ts demo=file-extension
import { getFileExtension } from '@greypan/js-kit'

const ext1: string = getFileExtension('archive.tar.gz') // 'gz'
const ext2: string = getFileExtension('INDEX.HTML') // 'html'

console.log(ext1, ext2)
```

```js
import { getFileExtension } from '@greypan/js-kit'

const ext1 = getFileExtension('archive.tar.gz') // 'gz'
const ext2 = getFileExtension('INDEX.HTML') // 'html'

console.log(ext1, ext2)
```

## API

| 函数               | 签名                           | 说明                                                                                                                                                                                     |
| ------------------ | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getFileExtension` | `(filename: string) => string` | 返回小写且不含前导点号的文件扩展名；输入为空或非字符串时抛出 `'Filename is invalid.'`，无有效扩展名时（如 `'README'`、`'.gitignore'`、`'report.'`）抛出 `'Filename has no extension.'`。 |
