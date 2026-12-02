import { useRef, useState } from 'react'

export default function Demo() {
  const formRef = useRef<HTMLFormElement>(null)
  const [submitted, setSubmitted] = useState('')
  const [day, setDay] = useState('wed')

  return (
    <form
      ref={formRef}
      className="flex flex-col items-start gap-3"
      onSubmit={event => {
        event.preventDefault()
        const fields: string[] = []
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value === 'string') fields.push(`${name}=${value}`)
        }
        setSubmitted(fields.join(' · '))
      }}
    >
      <web-ui-segmented
        name="day"
        aria-label="Weekday"
        value={day}
        onInput={event => setDay(event.currentTarget.value)}
      >
        <web-ui-segmented-trigger value="mon">Mon</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="tue">Tue</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="wed">Wed</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="thu">Thu</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="fri">Fri</web-ui-segmented-trigger>
      </web-ui-segmented>
      <div className="flex flex-wrap items-center gap-3">
        <web-ui-button type="submit">Submit</web-ui-button>
        <web-ui-button
          onClick={() => {
            formRef.current?.reset()
            setSubmitted('')
            setDay('wed')
          }}
        >
          Reset
        </web-ui-button>
        <output className="text-sm text-(--wui-color-text-secondary)">
          {submitted === '' ? 'Not submitted yet' : submitted}
        </output>
      </div>
    </form>
  )
}
