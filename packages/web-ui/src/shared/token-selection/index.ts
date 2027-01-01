export { defineTokenCache, type TokenCacheApi } from './cache'
export {
  clampTokenCursor,
  createTokenLabelGuard,
  type TokenLabelGuard,
  focusOverflowRemoveButton,
  handleOverflowListKeydown,
  hasSelectedTokenLabelText,
  isEventInsideOverflowPopover,
  isSecondaryControlKeydown,
  isTokenLabelEvent,
  moveTokenCursorLeft,
  moveTokenCursorRight,
  scheduleOverflowPopoverBlurHide
} from './cursor'
export { defineTokenLayoutMeasure, type TokenLayoutMeasureApi, type TokenLayoutMeasureHost } from './measure'
export { extractOptionPrefix, renderTokenPrefix } from './prefix-icon'
export { default as tokenStyle } from './token.css?inline'
export type {
  ResolvedTokenItem,
  TokenPrefixIconDescriptor,
  TokenSelectionAriaLabelKey,
  TokenSelectionAriaLabels
} from './types'
export {
  formatTokenAriaLabel,
  normalizeStringArray,
  parseRestoredStringArray,
  resolveEffectiveVisibleCount,
  resolveVisibleTokenValue,
  sliceVisibleTail,
  valuesEqual
} from './value-utils'

export const TOKEN_OVERLAY_VARIABLES = [
  '--wui-token-height',
  '--wui-token-font-size',
  '--wui-token-gap',
  '--wui-token-bg',
  '--wui-token-color',
  '--wui-token-highlight-bg',
  '--wui-token-highlight-color',
  '--wui-token-overflow-color',
  '--wui-token-popover-max-width'
] as const
