/**
 * Convert a drop position (row/column index and whether the pointer is past the midpoint)
 * into the final target index expected by Lexical's `$moveTableRow` / `$moveTableColumn`.
 */
export function resolveTableDragTargetIndex(originIndex: number, hitIndex: number, after: boolean): number {
  const slot = hitIndex + (after ? 1 : 0)
  return originIndex < slot ? slot - 1 : slot
}
