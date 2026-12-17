import { base64ToFile, fileToBase64, getImageInfo, isSameFileType, isValidBase64 } from '@greypan/browser-kit'

// --- 1. Core API usage ---
const samplePng =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

async function inspectFile(file: File) {
  const [b64, same] = await Promise.all([fileToBase64(file), isSameFileType(file, base64ToFile(samplePng, 'ref'))])
  const info = file.type.startsWith('image/') ? await getImageInfo(file) : null
  return { name: file.name, validB64: isValidBase64(b64), sameAsPng: same, info }
}

// --- 2. Sandbox interactive DOM ---
const input = Object.assign(document.createElement('input'), { type: 'file', hidden: true })
const pickBtn = Object.assign(document.createElement('web-ui-button'), {
  textContent: 'Choose file',
  variant: 'secondary' as const
})
const btn = Object.assign(document.createElement('web-ui-button'), {
  textContent: 'Inspect 1x1 PNG',
  variant: 'primary' as const
})
const out = document.createElement('pre')

const show = async (file: File) => {
  out.textContent = JSON.stringify(await inspectFile(file), null, 2)
}
pickBtn.addEventListener('click', () => input.click())
btn.addEventListener('click', () => void show(base64ToFile(samplePng, 'pixel.png')))
input.addEventListener('change', () => {
  if (input.files?.[0]) void show(input.files[0])
})
document.body.append(btn, pickBtn, input, out)
