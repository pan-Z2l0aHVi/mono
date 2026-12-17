import { toast } from '@greypan/web-ui'
import { useEffect } from 'react'

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="flex flex-wrap gap-2">
      <web-ui-button
        onClick={() => {
          toast({
            heading: 'Saved',
            message: 'Changes written to the cloud',
            type: 'info',
            position: 'top-center',
            duration: 4000,
            closable: true,
            showTimestamp: true
          })
        }}
      >
        With heading and close button
      </web-ui-button>
      <web-ui-button
        variant="secondary"
        onClick={() => {
          toast({
            heading: 'Syncing in background',
            message: 'This notice closes automatically after 6 seconds',
            type: 'warning',
            position: 'bottom-right',
            duration: 6000,
            closable: false
          })
        }}
      >
        Without close button
      </web-ui-button>
    </div>
  )
}
