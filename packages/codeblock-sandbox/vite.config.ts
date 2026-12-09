import type { UserConfig } from 'vite-plus'

export default {
  pack: [
    {
      entry: {
        index: 'src/index.ts',
        core: 'src/core/index.ts',
        client: 'src/client/index.ts'
      },
      dts: true,
      tsconfig: './tsconfig.app.json'
    },
    {
      entry: {
        vite: 'src/vite/index.ts'
      },
      dts: true,
      tsconfig: './tsconfig.node.json'
    }
  ]
} satisfies UserConfig
