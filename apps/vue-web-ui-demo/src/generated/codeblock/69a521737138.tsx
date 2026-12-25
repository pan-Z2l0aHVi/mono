export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      <div className="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200">
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
          <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
          <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
          <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
        </svg>
        <web-ui-spinner size={28} variant="icon"></web-ui-spinner>
      </div>
      <div className="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200">
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
          <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
          <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
          <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
        </svg>
        <web-ui-spinner size={28} variant="box"></web-ui-spinner>
      </div>
      <div className="relative flex h-36 w-52 items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br from-sky-200 via-amber-100 to-rose-200">
        <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 208 144" aria-hidden="true">
          <circle cx="48" cy="40" r="24" fill="#fbbf24" opacity="0.85" />
          <path d="M0 112 L58 64 L112 96 L156 54 L208 106 L208 144 L0 144 Z" fill="#0f766e" opacity="0.72" />
          <path d="M0 128 L76 82 L144 114 L208 78 L208 144 L0 144 Z" fill="#1e293b" opacity="0.55" />
        </svg>
        <web-ui-spinner size={28} variant="box" description="Loading image"></web-ui-spinner>
      </div>
    </div>
  )
}
