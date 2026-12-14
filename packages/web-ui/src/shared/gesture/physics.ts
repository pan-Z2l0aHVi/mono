/**
 * 物理运动与数学辅助函数（阻尼、钳制与归一化）
 */

/**
 * 钳制数值在 [min, max] 范围内
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * 寻找与目标值距离最近的采样点索引。
 * @param value 目标数值
 * @param points 采样点数组
 * @returns 最近采样点的下标（空数组返回 -1）
 */
export function snapToNearest(value: number, points: number[]): number {
  if (points.length === 0) return -1
  let minDistance = Infinity
  let nearestIndex = 0
  for (let i = 0; i < points.length; i++) {
    const dist = Math.abs(value - points[i])
    if (dist < minDistance) {
      minDistance = dist
      nearestIndex = i
    }
  }
  return nearestIndex
}

/**
 * 将数值钳制并归一化到 [0, 1] 区间（0 对应 min，1 对应 max）。
 * @param value 输入值
 * @param min 最小值
 * @param max 最大值
 */
export function normalizeProgress(value: number, min: number, max: number): number {
  if (max <= min) return 0
  const clamped = clamp(value, min, max)
  return (clamped - min) / (max - min)
}

/**
 * 「不允许方向」的过冲阻尼。
 *
 * 允许方向原样 1:1 通过（由调用方保证传入的符号空间正确）；反向按平方根压缩，压缩比
 * 随位移增大而下降、天然自限幅（400px 过冲只剩 20px），因此不需要额外的位移上限。
 *
 * 它阻尼的是**本次手势自零点起的增量**，调用方再把它叠加到抓取瞬间的基准位移上
 * （`base + damp(delta)`）；直接阻尼总位移会把基准位移也一起压缩。
 * @param delta 自手势零点起、沿拖拽主轴的增量；正值 = 允许方向
 */
export function dampOverscroll(delta: number): number {
  if (delta >= 0) return delta
  return Math.sign(delta) * Math.abs(delta) ** 0.5
}

/**
 * 计算元素在当前 CSS 变换下的布局缩放比（可视盒尺寸 / 布局盒尺寸）。
 *
 * 用于把视口坐标下的增量（如 `getBoundingClientRect()` 差值）换算回未缩放的布局坐标
 * （如 `scrollTop`、`left`）。`offsetWidth` / `offsetHeight` 为 0 时（如 jsdom 或未布局元素）
 * 回退到 `1`，避免除以 0。
 */
export function getLayoutScale(
  el: HTMLElement,
  rect: Pick<DOMRectReadOnly, 'width' | 'height'> = el.getBoundingClientRect()
): { x: number; y: number } {
  return {
    x: el.offsetWidth ? rect.width / el.offsetWidth : 1,
    y: el.offsetHeight ? rect.height / el.offsetHeight : 1
  }
}

/**
 * 判断二维点（如指针视口坐标）是否落在给定矩形闭区间内。
 */
export function isPointInRect(
  point: { readonly x: number; readonly y: number },
  rect: Pick<DOMRectReadOnly, 'left' | 'right' | 'top' | 'bottom'>
): boolean {
  return point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom
}
