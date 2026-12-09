import type { UserConfig } from 'vite-plus'

export default {
  pack: {
    entry: 'src/index.ts',
    dts: true,
    tsconfig: './tsconfig.app.json'
  }
} satisfies UserConfig
