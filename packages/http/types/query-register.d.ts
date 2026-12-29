import '@tanstack/query-core'

import type { AppHttpError } from '../dist/errors.d.ts'
import type { AppMutationMeta, AppQueryMeta } from '../dist/query/index.d.ts'

declare module '@tanstack/query-core' {
  interface Register {
    defaultError: AppHttpError
    queryMeta: AppQueryMeta
    mutationMeta: AppMutationMeta
  }
}
