import { canUseDOM } from '@greypan/browser-kit/env'

export const MONO_GITHUB_REPO_URL = 'https://github.com/pan-Z2l0aHVi/mono'
export const GITHUB_LABEL = 'GitHub'

/** 在新标签页打开 mono 仓库，供所有 demo 顶栏 GitHub 入口复用。 */
export function openGithubRepo(): void {
  if (!canUseDOM()) return
  window.open(MONO_GITHUB_REPO_URL, '_blank', 'noopener,noreferrer')
}
