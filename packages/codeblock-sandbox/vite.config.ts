import type { UserConfig } from 'vite-plus'

export default {
  pack: [
    {
      entry: 'src/index.ts',
      dts: true
    },
    {
      entry: 'src/client.ts',
      dts: true
    },
    {
      entry: 'src/vite.ts',
      dts: true
    }
  ]
} satisfies UserConfig
