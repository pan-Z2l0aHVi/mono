import { toast } from '@greypan/web-ui'
import { useEffect } from 'react'

const UPLOAD_ID = 'demo-upload'

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="flex flex-wrap gap-2">
      <web-ui-button onClick={() => toast.info('正在上传 0%', { id: UPLOAD_ID, duration: 0 })}>开始上传</web-ui-button>
      <web-ui-button variant="secondary" onClick={() => toast.info('正在上传 60%', { id: UPLOAD_ID })}>
        进度 60%
      </web-ui-button>
      <web-ui-button variant="secondary" onClick={() => toast.success('上传完成', { id: UPLOAD_ID, duration: 3000 })}>
        完成
      </web-ui-button>
    </div>
  )
}
