import { imagePreview } from '@greypan/web-ui'
import { useState } from 'react'

const artworkImage = (sky: string, horizon: string, ridge: string, glow: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640" width="960" height="640"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${sky}"/><stop offset="100%" stop-color="${horizon}"/></linearGradient><radialGradient id="o" cx="68%" cy="32%" r="36%"><stop offset="0%" stop-color="${glow}" stop-opacity="0.9"/><stop offset="100%" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="960" height="640" fill="url(#s)"/><circle cx="650" cy="205" r="210" fill="url(#o)"/><circle cx="650" cy="205" r="56" fill="${glow}" fill-opacity="0.88"/><path d="M0 440 Q220 330 460 405 T960 375 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.48"/><path d="M0 500 Q280 410 560 485 T960 455 L960 640 L0 640 Z" fill="${ridge}" fill-opacity="0.88"/></svg>`
  )}`

const IMAGES = [
  { src: artworkImage('#1c2a44', '#5b7aa6', '#162033', '#f4d9b8'), alt: '暮色雪山剪影插画' },
  { src: artworkImage('#3a2433', '#c97d5d', '#2a1a24', '#fde4c3'), alt: '落日赤陶沙丘插画' },
  { src: artworkImage('#183032', '#5b9288', '#122426', '#d9f0e6'), alt: '海雾远山插画' },
  { src: artworkImage('#1d1e33', '#56598a', '#141526', '#e2d9f3'), alt: '月夜山脊插画' }
]

export default function Demo() {
  const [status, setStatus] = useState('尚未打开')

  function open() {
    const preview = imagePreview({ images: IMAGES, toolbar: true })
    // 切图会把缩放复位到 1x，所以先 goTo 再 zoomIn。
    preview.goTo(1)
    preview.zoomIn()
    setStatus(`第 ${preview.index + 1} 张 · 缩放 ${Math.round(preview.scale * 100)}%`)
    void preview.closed.then(() => setStatus('预览已关闭'))
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-button onClick={open}>打开并跳到第 2 张</web-ui-button>
      <output className="text-sm text-(--wui-color-text-secondary)">{status}</output>
    </div>
  )
}
