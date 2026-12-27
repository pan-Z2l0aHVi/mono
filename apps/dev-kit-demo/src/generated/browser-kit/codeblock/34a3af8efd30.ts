import { createSectionHashController, decodeHashId } from '@greypan/browser-kit/section-hash'

export function mountSectionHash(
  getContainer: () => HTMLElement | null,
  replaceRouterHash: (hash: string | undefined) => void | Promise<unknown>
) {
  const controller = createSectionHashController({
    getContainer,
    selector: 'section[id]',
    scrollMargin: target => (target?.id.startsWith('faq-') ? 96 : 80),
    replaceHash: nextHash => replaceRouterHash(decodeHashId(nextHash) || undefined)
  })
  controller.start()
  return controller
}
