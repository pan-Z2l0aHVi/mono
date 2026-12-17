import { toast } from '@greypan/web-ui'
import { useEffect } from 'react'

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="flex flex-wrap gap-2">
      <web-ui-button
        onClick={() => {
          toast({
            heading: '已保存',
            message: '改动已写入云端',
            type: 'info',
            position: 'top-center',
            duration: 4000,
            closable: true,
            showTimestamp: true
          })
        }}
      >
        带标题与关闭按钮
      </web-ui-button>
      <web-ui-button
        variant="secondary"
        onClick={() => {
          toast({
            heading: '正在后台同步',
            message: '该提示将在 6 秒后自动关闭',
            type: 'warning',
            position: 'bottom-right',
            duration: 6000,
            closable: false
          })
        }}
      >
        不显示关闭按钮
      </web-ui-button>
    </div>
  )
}
