import { canUseDOM, createEnv, isBrowserOrWorker } from './detect'

export const env = createEnv()
export { canUseDOM, isBrowserOrWorker }
