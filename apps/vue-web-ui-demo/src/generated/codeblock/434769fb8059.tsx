const cities = [
  { value: 'tokyo', label: 'Tokyo' },
  { value: 'seoul', label: 'Seoul' },
  { value: 'singapore', label: 'Singapore' },
  { value: 'sydney', label: 'Sydney' },
  { value: 'london', label: 'London' },
  { value: 'paris', label: 'Paris' },
  { value: 'berlin', label: 'Berlin' },
  { value: 'amsterdam', label: 'Amsterdam' },
  { value: 'zurich', label: 'Zurich' },
  { value: 'new-york', label: 'New York' },
  { value: 'san-francisco', label: 'San Francisco' },
  { value: 'seattle', label: 'Seattle' },
  { value: 'toronto', label: 'Toronto' },
  { value: 'vancouver', label: 'Vancouver' }
]

export default function Demo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <web-ui-select aria-label="Few options" placeholder="Short list (no scrollbar)">
        <web-ui-option value="tokyo" label="Tokyo"></web-ui-option>
        <web-ui-option value="seoul" label="Seoul"></web-ui-option>
        <web-ui-option value="singapore" label="Singapore"></web-ui-option>
      </web-ui-select>
      <web-ui-select aria-label="Long city list" placeholder="Select city (scrolls past 280px)">
        {cities.map(city => (
          <web-ui-option key={city.value} value={city.value} label={city.label}></web-ui-option>
        ))}
      </web-ui-select>
    </div>
  )
}
