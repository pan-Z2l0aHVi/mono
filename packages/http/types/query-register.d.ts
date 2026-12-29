import '@tanstack/query-core'

import type { AppHttpError } from '../dist/errors'
import type { AppMutationMeta, AppQueryMeta } from '../dist/query/index'

declare module '@tanstack/query-core' {
  interface Register {
    defaultError: AppHttpError
    queryMeta: AppQueryMeta
    mutationMeta: AppMutationMeta
  }
}
