import { getFileExtension } from '@greypan/js-kit'

const ext1 = getFileExtension('archive.tar.gz') // 'gz'
const ext2 = getFileExtension('INDEX.HTML') // 'html'

console.log(ext1, ext2)
