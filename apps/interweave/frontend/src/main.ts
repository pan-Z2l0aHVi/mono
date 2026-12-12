function isWebPreviewEntry(): boolean {
  if (typeof window === 'undefined') return false
  const pathname = window.location.pathname.replace(/\/+$/, '')
  return pathname === '/web-preview'
}

if (isWebPreviewEntry()) {
  void import('./web-preview/bootstrap').then(mod => mod.mountWebPreview())
} else {
  void import('./app-bootstrap').then(mod => mod.mountMainApp())
}
