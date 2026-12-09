import type { UserConfig } from 'vite-plus'

export default {
  pack: [
    {
      entry: 'src/vite.ts',
      dts: true,
      tsconfig: './tsconfig.node.json'
    },
    {
      entry: 'src/webpack.ts',
      dts: true,
      tsconfig: './tsconfig.node.json'
    }
  ]
} satisfies UserConfig
