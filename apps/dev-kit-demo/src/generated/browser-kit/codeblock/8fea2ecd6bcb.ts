type PageErrorEvent = {
  event: 'page_error'
  timestamp: number
  payload: {
    error: {
      category: 'uncaught' | 'unhandled_rejection'
      message: string
      filename?: string
      lineno?: number
      colno?: number
      stack?: string
    }
    [key: string]: unknown
  }
}
