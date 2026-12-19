export interface RecoveryCandidate {
  sourceID: string
  path: string
  size: number
  modifiedAt: number
  matchReasons: string[]
  snapshot: string
}
