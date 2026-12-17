import { toast } from '@greypan/web-ui'
import { useEffect } from 'react'

const UPLOAD_ID = 'demo-upload'

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="flex flex-wrap gap-2">
      <web-ui-button onClick={() => toast.info('Uploading 0%', { id: UPLOAD_ID, duration: 0 })}>
        Start upload
      </web-ui-button>
      <web-ui-button variant="secondary" onClick={() => toast.info('Uploading 60%', { id: UPLOAD_ID })}>
        Progress 60%
      </web-ui-button>
      <web-ui-button
        variant="secondary"
        onClick={() => toast.success('Upload complete', { id: UPLOAD_ID, duration: 3000 })}
      >
        Finish
      </web-ui-button>
    </div>
  )
}
