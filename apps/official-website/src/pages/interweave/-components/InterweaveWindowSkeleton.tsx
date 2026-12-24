const SKELETON_ROWS = [
  { y: 84, titleW: 168, metaW: 248, tags: 2 },
  { y: 154, titleW: 192, metaW: 236, tags: 2 },
  { y: 224, titleW: 148, metaW: 228, tags: 2 },
  { y: 294, titleW: 214, metaW: 256, tags: 2 },
  { y: 364, titleW: 232, metaW: 264, tags: 2 },
  { y: 434, titleW: 246, metaW: 218, tags: 2 },
  { y: 504, titleW: 158, metaW: 224, tags: 2 },
  { y: 574, titleW: 176, metaW: 220, tags: 2 },
  { y: 644, titleW: 162, metaW: 216, tags: 2 }
] as const

export function InterweaveWindowSkeleton() {
  return (
    <svg
      viewBox="0 0 1200 720"
      preserveAspectRatio="xMidYMid slice"
      className="h-full w-full motion-safe:animate-pulse"
      aria-hidden="true"
    >
      {/* Floating macOS sidebar card matching real Interweave Library layout (8px inset, 24px radius) */}
      <rect x="8" y="8" width="236" height="704" rx="24" fill="var(--iw-skeleton-surface)" />
      <rect
        x="8.5"
        y="8.5"
        width="235"
        height="703"
        rx="23.5"
        fill="none"
        stroke="var(--site-border)"
        strokeWidth="1"
      />

      {/* Primary navigation rows: Library (active), Gallery, Graph */}
      <rect x="18" y="54" width="216" height="36" rx="18" fill="var(--iw-skeleton-block-strong)" />
      <circle cx="38" cy="72" r="7" fill="var(--iw-skeleton-block-strong)" />
      <rect x="54" y="66" width="62" height="12" rx="6" fill="var(--iw-skeleton-block-strong)" />

      <circle cx="38" cy="112" r="7" fill="var(--iw-skeleton-block)" />
      <rect x="54" y="106" width="56" height="12" rx="6" fill="var(--iw-skeleton-block)" />

      <circle cx="38" cy="150" r="7" fill="var(--iw-skeleton-block)" />
      <rect x="54" y="144" width="50" height="12" rx="6" fill="var(--iw-skeleton-block)" />

      {/* Sidebar bottom divider, Settings row, and collapse toggle */}
      <line x1="20" y1="612" x2="232" y2="612" stroke="var(--site-border)" strokeWidth="1" />
      <circle cx="38" cy="642" r="7" fill="var(--iw-skeleton-block)" />
      <rect x="54" y="636" width="64" height="12" rx="6" fill="var(--iw-skeleton-block)" />
      <rect x="29" y="672" width="18" height="14" rx="4" fill="var(--iw-skeleton-block)" />

      {/* Main viewport top toolbar: back/forward history pill + right action buttons */}
      <rect x="276" y="16" width="68" height="36" rx="18" fill="var(--iw-skeleton-surface)" />
      <rect
        x="276.5"
        y="16.5"
        width="67"
        height="35"
        rx="17.5"
        fill="none"
        stroke="var(--site-border)"
        strokeWidth="1"
      />

      <circle cx="1002" cy="34" r="18" fill="var(--iw-skeleton-block-strong)" />
      <rect x="1030" y="16" width="64" height="36" rx="18" fill="var(--iw-skeleton-surface)" />
      <rect
        x="1030.5"
        y="16.5"
        width="63"
        height="35"
        rx="17.5"
        fill="none"
        stroke="var(--site-border)"
        strokeWidth="1"
      />
      <circle cx="1120" cy="34" r="18" fill="var(--iw-skeleton-surface)" />
      <circle cx="1120" cy="34" r="17.5" fill="none" stroke="var(--site-border)" strokeWidth="1" />
      <circle cx="1166" cy="34" r="18" fill="var(--iw-skeleton-surface)" />
      <circle cx="1166" cy="34" r="17.5" fill="none" stroke="var(--site-border)" strokeWidth="1" />

      {/* Library resource rows matching thumbnail + title/meta + right-aligned tag pills */}
      {SKELETON_ROWS.map(row => (
        <g key={row.y}>
          <rect x="288" y={row.y} width="42" height="42" rx="11" fill="var(--iw-skeleton-block-strong)" />
          <rect x="346" y={row.y + 4} width={row.titleW} height="13" rx="6.5" fill="var(--iw-skeleton-block-strong)" />
          <rect x="346" y={row.y + 26} width={row.metaW} height="10" rx="5" fill="var(--iw-skeleton-block)" />
          <rect x="1026" y={row.y + 6} width="64" height="11" rx="5.5" fill="var(--iw-skeleton-block)" />
          {row.tags > 1 && (
            <rect x="1102" y={row.y + 6} width="64" height="11" rx="5.5" fill="var(--iw-skeleton-block)" />
          )}
        </g>
      ))}
    </svg>
  )
}
