const cities = [
  { value: 'beijing', label: '北京' },
  { value: 'shanghai', label: '上海' },
  { value: 'guangzhou', label: '广州' },
  { value: 'shenzhen', label: '深圳' },
  { value: 'hangzhou', label: '杭州' },
  { value: 'nanjing', label: '南京' },
  { value: 'suzhou', label: '苏州' },
  { value: 'chengdu', label: '成都' },
  { value: 'chongqing', label: '重庆' },
  { value: 'wuhan', label: '武汉' },
  { value: 'xian', label: '西安' },
  { value: 'xiamen', label: '厦门' },
  { value: 'qingdao', label: '青岛' },
  { value: 'dalian', label: '大连' }
]

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-select aria-label="少量选项" placeholder="少量选项（无滚动条）">
        <web-ui-option value="beijing" label="北京"></web-ui-option>
        <web-ui-option value="shanghai" label="上海"></web-ui-option>
        <web-ui-option value="hangzhou" label="杭州"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="城市长列表" placeholder="选择城市（超出 240px 滚动）">
        {cities.map(city => (
          <web-ui-option key={city.value} value={city.value} label={city.label}></web-ui-option>
        ))}
      </web-ui-select>
    </div>
  )
}
