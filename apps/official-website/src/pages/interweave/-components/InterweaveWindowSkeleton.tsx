import skeletonSvg from '@/assets/interweave/window-skeleton.svg?raw'

export function InterweaveWindowSkeleton() {
  return (
    <span
      className="block h-full w-full motion-safe:animate-pulse [&_svg]:h-full [&_svg]:w-full"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: skeletonSvg }}
    />
  )
}
