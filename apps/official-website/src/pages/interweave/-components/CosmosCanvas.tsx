import { useEffect, useRef } from 'react'

import { isReducedMotionPreferred, subscribeReducedMotion } from '@/utils/reduced-motion'
import type { SiteTheme } from '@/utils/theme'

interface StarNode {
  orbitRadius: number
  angle: number
  speed: number
  size: number
  cluster: number
  pulsePhase: number
}

function createStarNodes(): StarNode[] {
  // Deterministic orbital constellation echoing Interweave's Map cosmos view
  const seeds = [
    [0.14, 0.3, 0.00014, 3.0, 0],
    [0.18, 2.1, -0.00012, 2.4, 0],
    [0.21, 4.4, 0.00011, 2.6, 1],
    [0.27, 0.9, 0.00009, 3.2, 1],
    [0.3, 3.2, -0.00008, 2.2, 2],
    [0.34, 5.1, 0.00008, 2.8, 2],
    [0.38, 1.6, -0.00007, 2.1, 0],
    [0.42, 4.0, 0.00007, 3.1, 1],
    [0.46, 2.6, -0.00006, 2.3, 2],
    [0.5, 0.2, 0.00006, 2.5, 0],
    [0.54, 5.6, -0.00005, 2.0, 1],
    [0.58, 3.7, 0.00005, 2.7, 2],
    [0.62, 1.2, -0.00005, 1.9, 0],
    [0.66, 4.8, 0.00004, 2.4, 1],
    [0.7, 2.9, -0.00004, 2.0, 2],
    [0.74, 0.6, 0.00004, 1.8, 0]
  ] as const

  return seeds.map(([orbitRadius, angle, speed, size, cluster], index) => ({
    orbitRadius,
    angle,
    speed,
    size,
    cluster,
    pulsePhase: index * 0.7
  }))
}

export function CosmosCanvas({ theme }: { theme: SiteTheme }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const nodes = createStarNodes()
    let reducedMotion = isReducedMotionPreferred(canvas)
    let animationId = 0
    let pointerX = 0
    let pointerY = 0
    let targetPointerX = 0
    let targetPointerY = 0

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.max(1, Math.floor(rect.width * dpr))
      canvas.height = Math.max(1, Math.floor(rect.height * dpr))
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const onPointerMove = (event: PointerEvent) => {
      if (reducedMotion) return
      const nx = event.clientX / Math.max(window.innerWidth, 1) - 0.5
      const ny = event.clientY / Math.max(window.innerHeight, 1) - 0.5
      targetPointerX = nx * 18
      targetPointerY = ny * 12
    }

    const renderFrame = (time: number) => {
      const rect = canvas.getBoundingClientRect()
      const width = rect.width
      const height = rect.height
      if (width <= 0 || height <= 0) return

      pointerX += (targetPointerX - pointerX) * 0.05
      pointerY += (targetPointerY - pointerY) * 0.05

      ctx.clearRect(0, 0, width, height)

      const cx = width * 0.5 + pointerX
      const cy = height * 0.44 + pointerY
      const maxRadius = Math.min(width * 0.62, height * 0.92)

      const isDark = theme === 'dark'
      const ringStroke = isDark ? 'rgba(148, 179, 255, 0.075)' : 'rgba(30, 58, 138, 0.07)'
      const bridgeStroke = isDark ? 'rgba(116, 176, 255, 0.16)' : 'rgba(0, 112, 224, 0.14)'
      const clusterColors = isDark
        ? ['rgba(86, 174, 255, 0.9)', 'rgba(148, 145, 255, 0.85)', 'rgba(104, 219, 206, 0.82)']
        : ['rgba(0, 112, 224, 0.72)', 'rgba(79, 70, 229, 0.65)', 'rgba(13, 148, 136, 0.65)']

      // Concentric orbital arcs
      const ringFactors = [0.22, 0.38, 0.56, 0.74]
      ctx.lineWidth = 1
      ctx.strokeStyle = ringStroke
      for (const factor of ringFactors) {
        ctx.beginPath()
        ctx.ellipse(cx, cy, maxRadius * factor, maxRadius * factor * 0.62, -0.14, 0, Math.PI * 2)
        ctx.stroke()
      }

      // Compute star node positions
      const positions = nodes.map(node => {
        const theta = node.angle + (reducedMotion ? 0 : time * node.speed)
        const rx = maxRadius * node.orbitRadius
        const ry = rx * 0.62
        const cosRot = Math.cos(-0.14)
        const sinRot = Math.sin(-0.14)
        const localX = Math.cos(theta) * rx
        const localY = Math.sin(theta) * ry
        return {
          x: cx + localX * cosRot - localY * sinRot,
          y: cy + localX * sinRot + localY * cosRot,
          node
        }
      })

      // Subtle semantic bridge edges between same-cluster or nearby nodes
      ctx.lineWidth = 1
      ctx.strokeStyle = bridgeStroke
      for (let i = 0; i < positions.length; i++) {
        const a = positions[i]
        for (let j = i + 1; j < positions.length; j++) {
          const b = positions[j]
          const dx = a.x - b.x
          const dy = a.y - b.y
          const dist = Math.hypot(dx, dy)
          if (dist < maxRadius * 0.34 && (a.node.cluster === b.node.cluster || dist < maxRadius * 0.18)) {
            ctx.beginPath()
            ctx.moveTo(a.x, a.y)
            ctx.lineTo(b.x, b.y)
            ctx.stroke()
          }
        }
      }

      // Draw luminous resource stars
      for (const pos of positions) {
        const pulse = reducedMotion ? 1 : 0.88 + 0.12 * Math.sin(time * 0.0014 + pos.node.pulsePhase)
        const radius = pos.node.size * pulse
        const color = clusterColors[pos.node.cluster % clusterColors.length]

        const glow = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, radius * 5)
        glow.addColorStop(0, color)
        glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
        ctx.fillStyle = glow
        ctx.beginPath()
        ctx.arc(pos.x, pos.y, radius * 5, 0, Math.PI * 2)
        ctx.fill()

        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2)
        ctx.fill()
      }

      if (!reducedMotion) {
        animationId = window.requestAnimationFrame(renderFrame)
      } else {
        animationId = 0
      }
    }

    const handleResize = () => {
      resize()
      if (reducedMotion) {
        renderFrame(0)
      }
    }

    const unsubscribeReducedMotion = subscribeReducedMotion(nextReduced => {
      reducedMotion = nextReduced
      if (nextReduced) {
        if (animationId) {
          window.cancelAnimationFrame(animationId)
          animationId = 0
        }
        pointerX = 0
        pointerY = 0
        targetPointerX = 0
        targetPointerY = 0
        renderFrame(0)
      } else if (!animationId) {
        animationId = window.requestAnimationFrame(renderFrame)
      }
    }, canvas)

    resize()
    window.addEventListener('resize', handleResize)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    renderFrame(0)

    return () => {
      unsubscribeReducedMotion()
      if (animationId) {
        window.cancelAnimationFrame(animationId)
        animationId = 0
      }
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('pointermove', onPointerMove)
    }
  }, [theme])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full opacity-90"
    />
  )
}
