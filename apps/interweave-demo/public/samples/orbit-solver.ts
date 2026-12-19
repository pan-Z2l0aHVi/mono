export interface KeplerOrbit {
  semiMajor: number
  semiMinor: number
  focusShift: number
  rotation: number
  initialPhase: number
  angularSpeed: number
}

/**
 * 求解开普勒椭圆轨道在时刻 t 的局部二维坐标。
 */
export function evaluateOrbitPosition(orbit: KeplerOrbit, t: number): { x: number; y: number } {
  const phase = orbit.initialPhase + orbit.angularSpeed * t
  const localX = orbit.semiMajor * Math.cos(phase) - orbit.focusShift
  const localY = orbit.semiMinor * Math.sin(phase)
  const cosR = Math.cos(orbit.rotation)
  const sinR = Math.sin(orbit.rotation)
  return {
    x: localX * cosR - localY * sinR,
    y: localX * sinR + localY * cosR
  }
}
