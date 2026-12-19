export declare enum ResourceKind {
  $zero = '',
  ResourceKindImage = 'image',
  ResourceKindVideo = 'video',
  ResourceKindAudio = 'audio',
  ResourceKindDocument = 'document',
  ResourceKindArchive = 'archive',
  ResourceKindWeb = 'web',
  ResourceKindJSON = 'json',
  ResourceKindFile = 'file'
}

export declare enum SourceType {
  $zero = '',
  SourceTypeFile = 'file',
  SourceTypeURL = 'url'
}

export declare enum SyncExclusionKind {
  $zero = '',
  SyncExclusionKindDir = 'dir',
  SyncExclusionKindFile = 'file',
  SyncExclusionKindGlob = 'glob',
  SyncExclusionKindDeletedFile = 'deleted_file'
}

export declare enum SyncFolderStatus {
  $zero = '',
  SyncFolderStatusActive = 'active',
  SyncFolderStatusPausedRootMissing = 'paused_root_missing',
  SyncFolderStatusPausedMassDelete = 'paused_mass_delete',
  SyncFolderStatusDegraded = 'degraded'
}

export declare enum TagColor {
  $zero = '',
  TagColorBlue = 'blue',
  TagColorEmerald = 'emerald',
  TagColorTeal = 'teal',
  TagColorCyan = 'cyan',
  TagColorSky = 'sky',
  TagColorIndigo = 'indigo',
  TagColorViolet = 'violet',
  TagColorPurple = 'purple',
  TagColorPink = 'pink',
  TagColorRed = 'red',
  TagColorOrange = 'orange',
  TagColorAmber = 'amber',
  TagColorYellow = 'yellow',
  TagColorGray = 'gray'
}
