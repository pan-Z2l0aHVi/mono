import { lucideChevronDown } from '@greypan/web-ui/icons'

const timezones = [
  'UTC-08:00 太平洋时间',
  'UTC-07:00 山地时间',
  'UTC-06:00 中部时间',
  'UTC-05:00 东部时间',
  'UTC+00:00 伦敦',
  'UTC+01:00 巴黎 / 柏林',
  'UTC+02:00 开罗 / 雅典',
  'UTC+03:00 莫斯科 / 利雅得',
  'UTC+04:00 迪拜',
  'UTC+05:30 孟买',
  'UTC+07:00 曼谷 / 雅加达',
  'UTC+08:00 北京 / 上海 / 台北',
  'UTC+09:00 东京 / 首尔',
  'UTC+10:00 悉尼'
]

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-dropdown>
        <web-ui-button slot="trigger" variant="secondary">
          短菜单（无滚动条）
          <web-ui-icon slot="suffix" size={14} icon={lucideChevronDown}></web-ui-icon>
        </web-ui-button>
        <web-ui-dropdown-item value="edit">编辑</web-ui-dropdown-item>
        <web-ui-dropdown-item value="copy">复制</web-ui-dropdown-item>
        <web-ui-dropdown-item value="archive">归档</web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-dropdown>
        <web-ui-button slot="trigger" variant="secondary">
          长菜单（超过 280px 滚动）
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
