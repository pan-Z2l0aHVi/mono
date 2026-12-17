import { toast } from '@greypan/web-ui'
import { useEffect } from 'react'

export default function Demo() {
  useEffect(() => () => toast.clear(), [])

  return (
    <div className="flex w-full flex-col items-start gap-4">
      <div className="flex flex-wrap gap-3">
        <web-ui-toast
          visible
          no-close-button
          type="success"
          heading="Changes saved"
          message="Synced to the cloud just now"
        ></web-ui-toast>
        <web-ui-toast
          visible
          no-close-button
          type="info"
          heading="Update ready"
          message="Version 2.4 is ready to install"
        ></web-ui-toast>
        <web-ui-toast
          visible
          no-close-button
          type="warning"
          heading="Storage almost full"
          message="92% of your 50 GB quota is in use"
        ></web-ui-toast>
        <web-ui-toast
          visible
          no-close-button
          type="error"
          heading="Export failed"
          message="Check your connection and try again"
        ></web-ui-toast>
      </div>
      <div className="flex flex-wrap gap-2">
        <web-ui-button
          variant="secondary"
          onClick={() => toast.success('Changes saved', { message: 'Synced to the cloud just now' })}
        >
          Trigger success
        </web-ui-button>
        <web-ui-button
          variant="secondary"
          onClick={() => toast.info('Update ready', { message: 'Version 2.4 is ready to install' })}
        >
          Trigger info
        </web-ui-button>
        <web-ui-button
          variant="secondary"
          onClick={() => toast.warning('Storage almost full', { message: '92% of your 50 GB quota is in use' })}
        >
          Trigger warning
        </web-ui-button>
        <web-ui-button
          variant="secondary"
          onClick={() => toast.error('Export failed', { message: 'Check your connection and try again' })}
        >
          Trigger error
        </web-ui-button>
      </div>
    </div>
  )
}
