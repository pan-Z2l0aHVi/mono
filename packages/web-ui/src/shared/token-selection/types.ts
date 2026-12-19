import type { IconifyIcon } from '@iconify/types'

export type TokenSelectionAriaLabelKey =
  | 'clear'
  | 'removeToken'
  | 'tokenFocused'
  | 'tokenAdded'
  | 'tokenRemoved'
  | 'tokensCleared'
  | 'overflowTokens'
  | 'selectedTokens'

export type TokenSelectionAriaLabels = Partial<Record<TokenSelectionAriaLabelKey, string>>

export type TokenPrefixIconDescriptor =
  | {
      readonly kind: 'web-ui-icon'
      readonly icon: IconifyIcon
      readonly spin: boolean
    }
  | {
      readonly kind: 'element'
      readonly node: Element
    }

export interface ResolvedTokenItem {
  readonly value: string
  readonly label: string
  readonly prefix?: TokenPrefixIconDescriptor
}
