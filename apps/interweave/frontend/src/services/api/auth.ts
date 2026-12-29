import type { AuthFailureReason } from '@greypan/http/client'

export interface InterweaveAuthAdapter {
  getAccessToken: () => string | null | undefined | Promise<string | null | undefined>
  refreshToken: () => Promise<string | null | undefined>
  onAuthFailed?: (reason: AuthFailureReason) => void | Promise<void>
}

const noopAuthAdapter: InterweaveAuthAdapter = {
  getAccessToken: () => null,
  refreshToken: async () => null
}

let activeAuthAdapter: InterweaveAuthAdapter = noopAuthAdapter

export function setAuthAdapter(adapter: InterweaveAuthAdapter): void {
  activeAuthAdapter = adapter
}

export function getAuthAdapter(): InterweaveAuthAdapter {
  return activeAuthAdapter
}

export function resetAuthAdapter(): void {
  activeAuthAdapter = noopAuthAdapter
}
