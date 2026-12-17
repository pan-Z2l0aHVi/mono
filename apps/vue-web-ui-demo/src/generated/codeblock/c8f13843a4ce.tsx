import { lucideChevronDown } from '@greypan/web-ui/icons'

const timezones = [
  'UTC-08:00 Pacific Time',
  'UTC-07:00 Mountain Time',
  'UTC-06:00 Central Time',
  'UTC-05:00 Eastern Time',
  'UTC+00:00 London',
  'UTC+01:00 Paris / Berlin',
  'UTC+02:00 Cairo / Athens',
  'UTC+03:00 Moscow / Riyadh',
  'UTC+04:00 Dubai',
  'UTC+05:30 Mumbai',
  'UTC+07:00 Bangkok / Jakarta',
  'UTC+08:00 Beijing / Shanghai / Taipei',
  'UTC+09:00 Tokyo / Seoul',
  'UTC+10:00 Sydney'
]

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-dropdown>
        <web-ui-button slot="trigger" variant="secondary">
          Short menu (no scrollbar)
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item value="edit">Edit</web-ui-dropdown-item>
        <web-ui-dropdown-item value="copy">Copy</web-ui-dropdown-item>
        <web-ui-dropdown-item value="archive">Archive</web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-dropdown>
        <web-ui-button slot="trigger" variant="secondary">
          Long menu (scrolls past 280px)
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        {timezones.map(tz => (
          <web-ui-dropdown-item key={tz} value={tz}>
            {tz}
          </web-ui-dropdown-item>
        ))}
      </web-ui-dropdown>
    </div>
  )
}
