/**
 * 32 位 FNV-1a + Murmur3 最终混合确定性哈希。
 * 用于天体视觉细节、行星/彗星自转与多星星团微扰的稳定随机分布。
 */
export function hashString32(input: string, salt = 0): number {
  let h = 0x811c9dc5 ^ salt
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

/**
 * 从 32 位哈希值的指定位偏移提取 [0, 1] 归一化字节分量。
 */
export function hashUnitByte(hash: number, shift: number): number {
  return ((hash >>> shift) & 0xff) / 255
}

/**
 * 基于字符串与可选盐值直接派生 [0, 1] 归一化 16 位确定性随机数。
 */
export function hashUnit16(input: string, salt = 0): number {
  return (hashString32(input, salt) & 0xffff) / 0xffff
}
