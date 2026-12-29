import {
  lucideBell,
  lucideCheck,
  lucideChevronDown,
  lucideChevronLeft,
  lucideChevronRight,
  lucideClipboardPaste,
  lucideCopy,
  lucideDownload,
  lucideExternalLink,
  lucideFolderOpen,
  lucideHeart,
  lucideImage,
  lucideInfo,
  lucideLink,
  lucideMail,
  lucideMinus,
  lucidePencil,
  lucidePlus,
  lucideRotateCcw,
  lucideSearch,
  lucideStar,
  lucideTag,
  lucideThumbsUp,
  lucideTrash2
} from '@greypan/icons/lucide'
import type {
  WebUiButton,
  WebUiCheckboxGroup,
  WebUiCombobox,
  WebUiEditableText,
  WebUiInput,
  WebUiInputNumber,
  WebUiMultiSelect,
  WebUiRadioGroup,
  WebUiSegmented,
  WebUiSelect,
  WebUiSlider,
  WebUiSvgDrawLines,
  WebUiSwitch
} from '@greypan/web-ui'
import { imagePreview } from '@greypan/web-ui/components/image-preview'
import { shake } from '@greypan/web-ui/components/shake'
import { toast } from '@greypan/web-ui/components/toast'
import { useRef, useState } from 'react'

import { useUiStore } from '@/stores/ui'

const AVATAR_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%234f46e5'/%3E%3Ccircle cx='48' cy='42' r='18' fill='%23c7d2fe'/%3E%3Ccircle cx='48' cy='86' r='26' fill='%23a5b4fc'/%3E%3C/svg%3E"

const gradientImage = (label: string, from: string, to: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="640"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="960" height="640" fill="url(#g)"/><text x="480" y="336" fill="#fff" font-family="sans-serif" font-size="64" text-anchor="middle">${label}</text></svg>`
  )}`

const gradientPlaceholder = (from: string, to: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="96" height="64" fill="url(#g)"/></svg>`
  )}`

const PREVIEW_IMAGES = [
  {
    src: gradientImage('01', '#0a84ff', '#5e5ce6'),
    alt: 'Preview 1',
    placeholder: gradientPlaceholder('#0a84ff', '#5e5ce6')
  },
  {
    src: gradientImage('02', '#30d158', '#0a84ff'),
    alt: 'Preview 2',
    placeholder: gradientPlaceholder('#30d158', '#0a84ff')
  }
]

const GROUPED_CARD_VALUE = '6222021234567890'
const ELLIPSIS_TEXT = 'very-long-component-filename-2026.tsx'
const SLIDER_MARK_LABELS = ['0%', '25%', '50%', '75%', '100%'] as const
const MAX_DRAWER_LAYERS = 8
const DRAWER_LAYER_INDICES = Array.from({ length: MAX_DRAWER_LAYERS }, (_, index) => index)

export function ComponentsOverview() {
  const mobile = useUiStore(state => state.mobile)

  const [inputValue, setInputValue] = useState('')
  const [numberValue, setNumberValue] = useState(5)
  const [selectValue, setSelectValue] = useState('react')
  const [multiSelectValue, setMultiSelectValue] = useState<string[]>(['react', 'vue'])
  const [comboboxValue, setComboboxValue] = useState<string[]>(['TypeScript'])
  const [switchChecked, setSwitchChecked] = useState(true)
  const [sliderValue, setSliderValue] = useState(40)
  const [markedSliderValue, setMarkedSliderValue] = useState(50)
  const [verticalSliderValue, setVerticalSliderValue] = useState(65)
  const [radioValue, setRadioValue] = useState('a')
  const [verticalRadioValue, setVerticalRadioValue] = useState('va')
  const [checkboxValue, setCheckboxValue] = useState<string[]>(['a'])
  const [verticalCheckboxValue, setVerticalCheckboxValue] = useState<string[]>(['va'])
  const [segmentedValue, setSegmentedValue] = useState('day')
  const [segmentedRaisedValue, setSegmentedRaisedValue] = useState('list')
  const [collapseOpen, setCollapseOpen] = useState(false)
  const [collapsePeekOpen, setCollapsePeekOpen] = useState(false)
  const [collapseHorizontalOpen, setCollapseHorizontalOpen] = useState(false)
  const [editableValue, setEditableValue] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [drawerLayers, setDrawerLayers] = useState<boolean[]>(() => Array(MAX_DRAWER_LAYERS).fill(false))

  const svgLinesRef = useRef<WebUiSvgDrawLines | null>(null)
  const shakeButtonRef = useRef<WebUiButton | null>(null)

  const setDrawerLayer = (index: number, open: boolean) => {
    setDrawerLayers(previous => previous.map((value, current) => (current === index ? open : value)))
  }

  const openImagePreview = () => {
    if (mobile) {
      imagePreview({ images: PREVIEW_IMAGES, swipe: true, closable: true, indicator: true })
    } else {
      imagePreview({ images: PREVIEW_IMAGES, toolbar: true, closable: true, nav: true, indicator: true })
    }
  }

  return (
    <section
      data-testid="components-overview"
      aria-label="组件总览"
      className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-4 pb-10"
    >
      {/* 1. Actions & Icons: Button, ButtonGroup, Icon, SVGDrawLines */}
      <web-ui-button data-overview-component="button">默认按钮</web-ui-button>
      <web-ui-button variant="primary">主要按钮</web-ui-button>
      <web-ui-button variant="secondary">次要按钮</web-ui-button>
      <web-ui-button variant="ghost">幽灵按钮</web-ui-button>
      <web-ui-button variant="danger">危险按钮</web-ui-button>
      <web-ui-button variant="primary" loading>
        加载中
      </web-ui-button>
      <web-ui-button disabled>禁用</web-ui-button>
      <web-ui-button icon aria-label="新增">
        <web-ui-icon icon={lucidePlus}></web-ui-icon>
      </web-ui-button>
      <web-ui-button-group>
        <web-ui-button icon aria-label="后退">
          <web-ui-icon icon={lucideChevronLeft}></web-ui-icon>
        </web-ui-button>
        <web-ui-button icon aria-label="前进">
          <web-ui-icon icon={lucideChevronRight}></web-ui-icon>
        </web-ui-button>
      </web-ui-button-group>

      <web-ui-button icon variant="ghost" data-overview-component="icon" aria-label="点赞">
        <web-ui-icon icon={lucideThumbsUp} size={20}></web-ui-icon>
      </web-ui-button>
      <web-ui-button
        icon
        variant="ghost"
        aria-label="喜欢"
        className="[--wui-button-color:var(--color-pink-500,#ec4899)]"
      >
        <web-ui-icon icon={lucideHeart} size={20}></web-ui-icon>
      </web-ui-button>
      <web-ui-button
        icon
        variant="ghost"
        data-overview-component="svg-draw-lines"
        aria-label="重播线条动画"
        className="[--wui-button-color:var(--wui-color-accent)]"
        onPointerEnter={() => void svgLinesRef.current?.replay()}
        onClick={() => void svgLinesRef.current?.replay()}
      >
        <web-ui-svg-draw-lines ref={svgLinesRef} duration={900}>
          <web-ui-icon icon={lucideStar} size={20}></web-ui-icon>
        </web-ui-svg-draw-lines>
      </web-ui-button>

      {/* 2. Text, Numeric & Selection Inputs: Input, Textarea, InputNumber, Select, MultiSelect, Autocomplete, Combobox */}
      <web-ui-input
        data-overview-component="input"
        className="[--wui-input-width:192px]"
        placeholder="输入文本"
        clearable
        value={inputValue}
        onInput={(event: React.FormEvent<WebUiInput>) => setInputValue(event.currentTarget.value)}
      >
        <web-ui-icon slot="prefix" icon={lucideSearch} size={16}></web-ui-icon>
      </web-ui-input>
      <web-ui-input className="[--wui-input-width:168px]" variant="secondary" value="次要输入" readonly></web-ui-input>
      <web-ui-input className="[--wui-input-width:160px]" variant="ghost" placeholder="幽灵输入"></web-ui-input>
      <web-ui-input className="[--wui-input-width:160px]" value="禁用输入" disabled></web-ui-input>

      <web-ui-textarea
        data-overview-component="textarea"
        className="[--wui-textarea-width:200px]"
        rows={2}
        placeholder="多行输入"
        clearable
      ></web-ui-textarea>
      <web-ui-textarea
        className="[--wui-textarea-width:184px]"
        variant="secondary"
        rows={2}
        placeholder="次要多行"
      ></web-ui-textarea>
      <web-ui-textarea
        className="[--wui-textarea-width:176px]"
        variant="ghost"
        rows={2}
        placeholder="幽灵多行"
      ></web-ui-textarea>
      <web-ui-textarea className="[--wui-textarea-width:176px]" rows={2} value="禁用多行" disabled></web-ui-textarea>

      <web-ui-input-number
        data-overview-component="input-number"
        value={numberValue}
        min={0}
        max={20}
        onChange={(event: React.ChangeEvent<WebUiInputNumber>) => setNumberValue(event.currentTarget.value)}
      ></web-ui-input-number>
      <web-ui-input-number variant="secondary" value={8} min={0} max={20}></web-ui-input-number>
      <web-ui-input-number variant="ghost" value={12} min={0} max={20}></web-ui-input-number>
      <web-ui-input-number value={10} disabled></web-ui-input-number>

      <web-ui-select
        data-overview-component="select"
        className="[--wui-input-width:156px]"
        value={selectValue}
        aria-label="选择框架"
        onChange={(event: React.ChangeEvent<WebUiSelect>) => setSelectValue(event.currentTarget.value)}
      >
        <web-ui-option value="react" label="React">
          React
        </web-ui-option>
        <web-ui-option value="vue" label="Vue">
          Vue
        </web-ui-option>
        <web-ui-option value="lit" label="Lit">
          Lit
        </web-ui-option>
      </web-ui-select>
      <web-ui-select className="[--wui-input-width:148px]" variant="secondary" value="vue" aria-label="次要选择">
        <web-ui-option value="react" label="React">
          React
        </web-ui-option>
        <web-ui-option value="vue" label="Vue">
          Vue
        </web-ui-option>
        <web-ui-option value="lit" label="Lit">
          Lit
        </web-ui-option>
      </web-ui-select>
      <web-ui-select className="[--wui-input-width:140px]" variant="ghost" value="lit" aria-label="幽灵选择">
        <web-ui-option value="react" label="React">
          React
        </web-ui-option>
        <web-ui-option value="vue" label="Vue">
          Vue
        </web-ui-option>
        <web-ui-option value="lit" label="Lit">
          Lit
        </web-ui-option>
      </web-ui-select>
      <web-ui-select className="[--wui-input-width:140px]" value="lit" disabled aria-label="禁用选择">
        <web-ui-option value="lit" label="Lit">
          Lit
        </web-ui-option>
      </web-ui-select>

      <web-ui-multi-select
        data-overview-component="multi-select"
        className="[--wui-input-width:220px]"
        value={multiSelectValue}
        max-tags={1}
        clearable
        aria-label="多选框架"
        onChange={(event: React.ChangeEvent<WebUiMultiSelect>) => setMultiSelectValue(event.currentTarget.value)}
      >
        <web-ui-option value="react" label="React">
          React
        </web-ui-option>
        <web-ui-option value="vue" label="Vue">
          Vue
        </web-ui-option>
        <web-ui-option value="lit" label="Lit">
          Lit
        </web-ui-option>
      </web-ui-multi-select>
      <web-ui-multi-select
        className="[--wui-input-width:184px]"
        variant="secondary"
        value={['vue']}
        aria-label="次要多选"
      >
        <web-ui-option value="react" label="React">
          React
        </web-ui-option>
        <web-ui-option value="vue" label="Vue">
          Vue
        </web-ui-option>
      </web-ui-multi-select>
      <web-ui-multi-select className="[--wui-input-width:176px]" variant="ghost" value={['lit']} aria-label="幽灵多选">
        <web-ui-option value="lit" label="Lit">
          Lit
        </web-ui-option>
      </web-ui-multi-select>

      <web-ui-autocomplete
        data-overview-component="autocomplete"
        className="[--wui-input-width:184px]"
        placeholder="自动补全"
        aria-label="自动补全"
      >
        <web-ui-option value="TypeScript" label="TypeScript">
          TypeScript
        </web-ui-option>
        <web-ui-option value="Tailwind CSS" label="Tailwind CSS">
          Tailwind CSS
        </web-ui-option>
        <web-ui-option value="Turborepo" label="Turborepo">
          Turborepo
        </web-ui-option>
      </web-ui-autocomplete>
      <web-ui-autocomplete
        className="[--wui-input-width:176px]"
        variant="secondary"
        placeholder="次要自动补全"
        aria-label="次要自动补全"
      >
        <web-ui-option value="TypeScript" label="TypeScript">
          TypeScript
        </web-ui-option>
        <web-ui-option value="Tailwind CSS" label="Tailwind CSS">
          Tailwind CSS
        </web-ui-option>
      </web-ui-autocomplete>
      <web-ui-autocomplete
        className="[--wui-input-width:168px]"
        variant="ghost"
        placeholder="幽灵自动补全"
        aria-label="幽灵自动补全"
      >
        <web-ui-option value="TypeScript" label="TypeScript">
          TypeScript
        </web-ui-option>
        <web-ui-option value="Turborepo" label="Turborepo">
          Turborepo
        </web-ui-option>
      </web-ui-autocomplete>

      <web-ui-combobox
        data-overview-component="combobox"
        className="[--wui-input-width:236px]"
        value={comboboxValue}
        placeholder="多选组合框"
        clearable
        allow-custom-value
        aria-label="多选组合框"
        onChange={(event: React.ChangeEvent<WebUiCombobox>) => setComboboxValue(event.currentTarget.value)}
      >
        <web-ui-option value="TypeScript" label="TypeScript">
          TypeScript
        </web-ui-option>
        <web-ui-option value="Tailwind CSS" label="Tailwind CSS">
          Tailwind CSS
        </web-ui-option>
        <web-ui-option value="Turborepo" label="Turborepo">
          Turborepo
        </web-ui-option>
      </web-ui-combobox>
      <web-ui-combobox
        className="[--wui-input-width:200px]"
        variant="secondary"
        value={['Tailwind CSS']}
        aria-label="次要多选组合框"
      >
        <web-ui-option value="TypeScript" label="TypeScript">
          TypeScript
        </web-ui-option>
        <web-ui-option value="Tailwind CSS" label="Tailwind CSS">
          Tailwind CSS
        </web-ui-option>
      </web-ui-combobox>
      <web-ui-combobox
        className="[--wui-input-width:192px]"
        variant="ghost"
        value={['Turborepo']}
        aria-label="幽灵多选组合框"
      >
        <web-ui-option value="Turborepo" label="Turborepo">
          Turborepo
        </web-ui-option>
      </web-ui-combobox>

      {/* 3. Toggles, Sliders & Choice Controls: Switch, Slider, Radio, Checkbox, Segmented */}
      <web-ui-switch
        data-overview-component="switch"
        checked={switchChecked}
        aria-label="启用开关"
        onChange={(event: React.ChangeEvent<WebUiSwitch>) => setSwitchChecked(event.currentTarget.checked)}
      ></web-ui-switch>
      <web-ui-switch aria-label="关闭开关"></web-ui-switch>
      <web-ui-switch checked disabled aria-label="禁用开关"></web-ui-switch>

      <web-ui-slider
        data-overview-component="slider"
        className="w-56 max-w-full"
        value={sliderValue}
        min={0}
        max={100}
        aria-label="数值滑块"
        onInput={(event: React.FormEvent<WebUiSlider>) => setSliderValue(event.currentTarget.value)}
      ></web-ui-slider>
      <div className="flex w-60 max-w-full flex-col gap-1.5">
        <web-ui-slider
          className="w-full"
          value={markedSliderValue}
          min={0}
          max={100}
          step={25}
          marks
          aria-label="刻度滑块"
          onInput={(event: React.FormEvent<WebUiSlider>) => setMarkedSliderValue(event.currentTarget.value)}
        ></web-ui-slider>
        <div className="flex justify-between text-xs tabular-nums text-(--wui-color-text-secondary)">
          {SLIDER_MARK_LABELS.map(label => (
            <span key={label}>{label}</span>
          ))}
        </div>
      </div>
      <web-ui-slider className="w-44 max-w-full" value={70} disabled aria-label="禁用滑块"></web-ui-slider>

      <web-ui-radio-group
        data-overview-component="radio"
        name="overview-radio"
        direction="horizontal"
        value={radioValue}
        onChange={(event: React.ChangeEvent<WebUiRadioGroup>) => setRadioValue(event.currentTarget.value)}
      >
        <web-ui-radio value="a">选项 A</web-ui-radio>
        <web-ui-radio value="b">选项 B</web-ui-radio>
        <web-ui-radio value="c" disabled>
          禁用
        </web-ui-radio>
      </web-ui-radio-group>

      <web-ui-checkbox-group
        data-overview-component="checkbox"
        name="overview-checkbox"
        direction="horizontal"
        value={checkboxValue}
        onChange={(event: React.ChangeEvent<WebUiCheckboxGroup>) => setCheckboxValue(event.currentTarget.value)}
      >
        <web-ui-checkbox value="a">已选</web-ui-checkbox>
        <web-ui-checkbox value="b">未选</web-ui-checkbox>
        <web-ui-checkbox value="c" disabled>
          禁用
        </web-ui-checkbox>
      </web-ui-checkbox-group>

      <web-ui-segmented
        data-overview-component="segmented"
        aria-label="周期切换"
        value={segmentedValue}
        onInput={(event: React.FormEvent<WebUiSegmented>) => setSegmentedValue(event.currentTarget.value)}
      >
        <web-ui-segmented-trigger value="day">日</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="week">周</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="month">月</web-ui-segmented-trigger>
      </web-ui-segmented>
      <web-ui-segmented
        variant="raised"
        aria-label="视图切换"
        value={segmentedRaisedValue}
        onInput={(event: React.FormEvent<WebUiSegmented>) => setSegmentedRaisedValue(event.currentTarget.value)}
      >
        <web-ui-segmented-trigger value="list">列表</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="grid">网格</web-ui-segmented-trigger>
        <web-ui-segmented-trigger value="gallery">画廊</web-ui-segmented-trigger>
      </web-ui-segmented>

      {/* 4. Collapse Variants (vertical / horizontal / peek) */}
      <web-ui-collapse
        data-overview-component="collapse"
        className="w-40"
        open={collapseOpen}
        onopen-change={(event: CustomEvent<{ open: boolean }>) => setCollapseOpen(event.detail.open)}
      >
        <web-ui-button full>
          <span>垂直折叠</span>
          <web-ui-icon
            slot="suffix"
            icon={lucideChevronDown}
            size={14}
            className={collapseOpen ? 'rotate-180' : ''}
          ></web-ui-icon>
        </web-ui-button>
        <div slot="content" className="px-3 py-2 text-sm text-(--wui-color-text-secondary)">
          点击按钮平滑展开或收起内容区域。
        </div>
      </web-ui-collapse>
      <web-ui-collapse
        horizontal
        peek="88px"
        className="flex max-w-full items-center gap-2"
        open={collapseHorizontalOpen}
        onopen-change={(event: CustomEvent<{ open: boolean }>) => setCollapseHorizontalOpen(event.detail.open)}
      >
        <web-ui-button className="flex-none">
          <span>水平折叠</span>
          <web-ui-icon
            slot="suffix"
            icon={lucideChevronRight}
            size={14}
            className={collapseHorizontalOpen ? 'rotate-180' : ''}
          ></web-ui-icon>
        </web-ui-button>
        <div slot="content" className="min-w-0">
          <div className="w-56 px-2 py-1 text-sm whitespace-nowrap text-(--wui-color-text-secondary)">
            沿水平方向展开，收起时在右边缘渐隐提示。
          </div>
        </div>
      </web-ui-collapse>
      <web-ui-collapse
        peek="56px"
        className="w-44"
        open={collapsePeekOpen}
        onopen-change={(event: CustomEvent<{ open: boolean }>) => setCollapsePeekOpen(event.detail.open)}
      >
        <web-ui-button full>
          <span>Peek 折叠</span>
          <web-ui-icon
            slot="suffix"
            icon={lucideChevronDown}
            size={14}
            className={collapsePeekOpen ? 'rotate-180' : ''}
          ></web-ui-icon>
        </web-ui-button>
        <div slot="content" className="space-y-1 px-3 py-2 text-xs leading-relaxed text-(--wui-color-text-secondary)">
          <p className="m-0">收起时保留预览高度并叠加底部羽化，</p>
          <p className="m-0">点击即可平滑展开全部内容。</p>
        </div>
      </web-ui-collapse>

      {/* 5. Vertical-Axis Controls & Empty */}
      <web-ui-button-group direction="vertical">
        <web-ui-button icon aria-label="放大">
          <web-ui-icon icon={lucidePlus}></web-ui-icon>
        </web-ui-button>
        <web-ui-button icon aria-label="缩小">
          <web-ui-icon icon={lucideMinus}></web-ui-icon>
        </web-ui-button>
        <web-ui-button icon aria-label="重置">
          <web-ui-icon icon={lucideRotateCcw}></web-ui-icon>
        </web-ui-button>
      </web-ui-button-group>

      <web-ui-slider
        vertical
        className="[--wui-slider-vertical-height:92px]"
        value={verticalSliderValue}
        min={0}
        max={100}
        aria-label="纵向滑块"
        onInput={(event: React.FormEvent<WebUiSlider>) => setVerticalSliderValue(event.currentTarget.value)}
      ></web-ui-slider>

      <web-ui-radio-group
        name="overview-radio-vertical"
        direction="vertical"
        value={verticalRadioValue}
        onChange={(event: React.ChangeEvent<WebUiRadioGroup>) => setVerticalRadioValue(event.currentTarget.value)}
      >
        <web-ui-radio value="va">方案 A</web-ui-radio>
        <web-ui-radio value="vb">方案 B</web-ui-radio>
        <web-ui-radio value="vc" disabled>
          禁用
        </web-ui-radio>
      </web-ui-radio-group>

      <web-ui-checkbox-group
        name="overview-checkbox-vertical"
        direction="vertical"
        value={verticalCheckboxValue}
        onChange={(event: React.ChangeEvent<WebUiCheckboxGroup>) => setVerticalCheckboxValue(event.currentTarget.value)}
      >
        <web-ui-checkbox value="va">项目 A</web-ui-checkbox>
        <web-ui-checkbox value="vb">项目 B</web-ui-checkbox>
        <web-ui-checkbox value="vc" disabled>
          禁用
        </web-ui-checkbox>
      </web-ui-checkbox-group>

      <web-ui-empty
        data-overview-component="empty"
        className="[--wui-empty-min-height:auto] [--wui-empty-padding:12px_16px]"
        title="暂无内容"
        description="尝试调整筛选条件，或稍后再试。"
      ></web-ui-empty>

      {/* 6. Text Display, Identity & Progress Indicators: EditableText, GroupedText, MiddleEllipsis, Avatar, Badge, Spinner, Progress */}
      <web-ui-editable-text
        data-overview-component="editable-text"
        value={editableValue ?? '点击就地编辑'}
        aria-label="可编辑文本"
        onChange={(event: React.ChangeEvent<WebUiEditableText>) => setEditableValue(event.currentTarget.value)}
      ></web-ui-editable-text>

      <web-ui-grouped-text
        data-overview-component="grouped-text"
        className="font-mono text-sm"
        value={GROUPED_CARD_VALUE}
        groups="card"
      ></web-ui-grouped-text>

      <web-ui-middle-ellipsis
        data-overview-component="middle-ellipsis"
        className="w-48 text-sm"
        text={ELLIPSIS_TEXT}
      ></web-ui-middle-ellipsis>

      <web-ui-avatar data-overview-component="avatar" src={AVATAR_SVG} alt="Grey" size={36}></web-ui-avatar>
      <web-ui-avatar name="Grey Pan" size={36}></web-ui-avatar>
      <web-ui-avatar shape="square" alt="Web UI" size={36}></web-ui-avatar>

      <web-ui-badge data-overview-component="badge" className="mr-2" count={5}>
        <web-ui-button>消息</web-ui-button>
      </web-ui-badge>
      <web-ui-badge className="mr-2" count={99}>
        <web-ui-icon icon={lucideBell} size={22}></web-ui-icon>
      </web-ui-badge>
      <web-ui-badge className="mr-1" dot>
        <web-ui-avatar src={AVATAR_SVG} alt="Grey" size={32}></web-ui-avatar>
      </web-ui-badge>

      <web-ui-spinner data-overview-component="spinner" size={16}></web-ui-spinner>
      <web-ui-spinner size={24}></web-ui-spinner>
      <web-ui-spinner size={32}></web-ui-spinner>
      <web-ui-spinner variant="box" size={24}></web-ui-spinner>

      <web-ui-progress
        data-overview-component="progress"
        className="w-36"
        value={35}
        aria-label="进度 35%"
      ></web-ui-progress>
      <web-ui-progress className="w-40" value={68} show-value aria-label="进度 68%"></web-ui-progress>
      <web-ui-progress className="w-36" value={82} sport aria-label="运动进度 82%"></web-ui-progress>

      <web-ui-progress-circle
        data-overview-component="progress-circle"
        value={68}
        showValue
        aria-label="环形进度 68%"
      ></web-ui-progress-circle>
      <web-ui-progress-circle variant="pie" value={42} aria-label="饼状进度 42%"></web-ui-progress-circle>

      {/* 7. Overlays, Menus & Interactive Feedback: Dialog, Drawer (up to 8 layers), Tooltip, Popover, Dropdown, ContextMenu, Toast, ImagePreview, Shake */}
      <web-ui-button data-testid="overview-dialog-trigger" onClick={() => setDialogOpen(true)}>
        对话框
      </web-ui-button>
      <web-ui-dialog
        data-overview-component="dialog"
        open={dialogOpen}
        heading="确认保存更改？"
        onopen-change={(event: CustomEvent<{ open: boolean }>) => setDialogOpen(event.detail.open)}
      >
        <p className="m-0 text-sm">确认后将立即应用本次修改，之后仍可随时调整。</p>
        <web-ui-button slot="footer" full variant="primary" onClick={() => setDialogOpen(false)}>
          保存更改
        </web-ui-button>
        <web-ui-button slot="footer" full variant="secondary" onClick={() => setDialogOpen(false)}>
          取消
        </web-ui-button>
      </web-ui-dialog>

      <web-ui-button data-testid="overview-drawer-trigger" onClick={() => setDrawerLayer(0, true)}>
        抽屉
      </web-ui-button>
      {DRAWER_LAYER_INDICES.map(index => {
        const layer = index + 1
        const hasNext = layer < MAX_DRAWER_LAYERS
        return (
          <web-ui-drawer
            key={layer}
            data-overview-component={index === 0 ? 'drawer' : undefined}
            data-drawer-layer={layer}
            open={drawerLayers[index]}
            placement={mobile ? 'bottom' : 'right'}
            draggable
            fullable
            heading={`详情面板 · 第 ${layer} 层`}
            onopen-change={(event: CustomEvent<{ open: boolean }>) => setDrawerLayer(index, event.detail.open)}
          >
            <p className="m-0 text-sm">
              {hasNext
                ? '支持拖拽调整尺寸或滑动关闭，双击边缘可切换全屏；继续点击下方按钮可预览多层叠放效果。'
                : '已达最大叠放层数（第 8 层），可拖拽或点击遮罩逐层关闭。'}
            </p>
            {hasNext ? (
              <web-ui-button slot="footer" variant="secondary" full onClick={() => setDrawerLayer(index + 1, true)}>
                {`打开第 ${layer + 1} 层`}
              </web-ui-button>
            ) : null}
          </web-ui-drawer>
        )
      })}

      <web-ui-tooltip data-overview-component="tooltip" content="悬停查看补充说明" portal>
        <web-ui-button>
          <web-ui-icon slot="prefix" icon={lucideInfo} size={15}></web-ui-icon>
          <span>提示</span>
        </web-ui-button>
      </web-ui-tooltip>

      <web-ui-popover data-overview-component="popover">
        <web-ui-button slot="trigger">弹出层</web-ui-button>
        <div className="text-sm">可承载说明或快捷操作的轻量浮层。</div>
      </web-ui-popover>

      <web-ui-dropdown data-overview-component="dropdown">
        <web-ui-button slot="trigger">下拉菜单</web-ui-button>
        <web-ui-dropdown-header>文档操作</web-ui-dropdown-header>
        <web-ui-dropdown-item value="open">
          <web-ui-icon slot="prefix" icon={lucideFolderOpen} size={14}></web-ui-icon>
          <span>打开</span>
          <span slot="suffix" className="opacity-45">
            ⌘O
          </span>
        </web-ui-dropdown-item>
        <web-ui-dropdown-item value="copy">
          <web-ui-icon slot="prefix" icon={lucideCopy} size={14}></web-ui-icon>
          <span>复制</span>
          <span slot="suffix" className="opacity-45">
            ⌘C
          </span>
        </web-ui-dropdown-item>
        <web-ui-dropdown-item value="paste" disabled>
          <web-ui-icon slot="prefix" icon={lucideClipboardPaste} size={14}></web-ui-icon>
          <span>粘贴</span>
          <span slot="suffix" className="opacity-45">
            ⌘V
          </span>
        </web-ui-dropdown-item>
        <web-ui-dropdown-item submenu>
          <web-ui-icon slot="prefix" icon={lucideExternalLink} size={14}></web-ui-icon>
          <span>共享</span>
          <web-ui-dropdown-item value="copy-link">
            <web-ui-icon slot="prefix" icon={lucideLink} size={14}></web-ui-icon>
            <span>拷贝链接</span>
          </web-ui-dropdown-item>
          <web-ui-dropdown-item value="mail">
            <web-ui-icon slot="prefix" icon={lucideMail} size={14}></web-ui-icon>
            <span>邮件发送</span>
          </web-ui-dropdown-item>
          <web-ui-dropdown-item value="download-copy">
            <web-ui-icon slot="prefix" icon={lucideDownload} size={14}></web-ui-icon>
            <span>下载副本</span>
          </web-ui-dropdown-item>
        </web-ui-dropdown-item>
        <web-ui-dropdown-divider></web-ui-dropdown-divider>
        {/* oxlint-disable-next-line shadcn/no-inline-styles -- 菜单项会 portal 进 Shadow DOM，Light DOM 类名无法穿透 */}
        <web-ui-dropdown-item value="trash" style={{ color: 'var(--wui-color-danger)' }}>
          <web-ui-icon slot="prefix" icon={lucideTrash2} size={14}></web-ui-icon>
          <span>移到废纸篓</span>
          <span slot="suffix" className="opacity-55">
            ⌘⌫
          </span>
        </web-ui-dropdown-item>
      </web-ui-dropdown>

      <web-ui-context-menu data-overview-component="context-menu">
        <div className="flex h-9 items-center rounded-xl border border-dashed border-(--wui-color-border) px-3 text-sm text-(--wui-color-text-secondary)">
          在此右键打开菜单
        </div>
        <web-ui-dropdown-item value="open">
          <web-ui-icon slot="prefix" icon={lucideFolderOpen} size={14}></web-ui-icon>
          <span>打开</span>
          <span slot="suffix" className="opacity-45">
            ⌘O
          </span>
        </web-ui-dropdown-item>
        <web-ui-dropdown-item value="rename">
          <web-ui-icon slot="prefix" icon={lucidePencil} size={14}></web-ui-icon>
          <span>重命名</span>
          <span slot="suffix" className="opacity-45">
            ↩
          </span>
        </web-ui-dropdown-item>
        <web-ui-dropdown-item value="copy">
          <web-ui-icon slot="prefix" icon={lucideCopy} size={14}></web-ui-icon>
          <span>拷贝</span>
          <span slot="suffix" className="opacity-45">
            ⌘C
          </span>
        </web-ui-dropdown-item>
        <web-ui-dropdown-item submenu>
          <web-ui-icon slot="prefix" icon={lucideTag} size={14}></web-ui-icon>
          <span>更多操作</span>
          <web-ui-dropdown-item value="star">
            <web-ui-icon slot="prefix" icon={lucideStar} size={14}></web-ui-icon>
            <span>设为星标</span>
          </web-ui-dropdown-item>
          <web-ui-dropdown-item value="copy-link">
            <web-ui-icon slot="prefix" icon={lucideLink} size={14}></web-ui-icon>
            <span>拷贝链接</span>
          </web-ui-dropdown-item>
          <web-ui-dropdown-item value="download">
            <web-ui-icon slot="prefix" icon={lucideDownload} size={14}></web-ui-icon>
            <span>下载</span>
          </web-ui-dropdown-item>
        </web-ui-dropdown-item>
        <web-ui-dropdown-divider></web-ui-dropdown-divider>
        {/* oxlint-disable-next-line shadcn/no-inline-styles -- 菜单项会 portal 进 Shadow DOM，Light DOM 类名无法穿透 */}
        <web-ui-dropdown-item value="trash" style={{ color: 'var(--wui-color-danger)' }}>
          <web-ui-icon slot="prefix" icon={lucideTrash2} size={14}></web-ui-icon>
          <span>移到废纸篓</span>
          <span slot="suffix" className="opacity-55">
            ⌘⌫
          </span>
        </web-ui-dropdown-item>
      </web-ui-context-menu>

      <web-ui-button
        data-overview-component="toast"
        onClick={() => toast.success('已保存更改', { message: '最新设置已同步生效' })}
      >
        <web-ui-icon slot="prefix" icon={lucideCheck} size={15}></web-ui-icon>
        <span>通知</span>
      </web-ui-button>

      <web-ui-button data-overview-component="image-preview" onClick={openImagePreview}>
        <web-ui-icon slot="prefix" icon={lucideImage} size={15}></web-ui-icon>
        <span>图片预览</span>
      </web-ui-button>

      <web-ui-button
        ref={shakeButtonRef}
        data-overview-component="shake"
        onClick={() => shake(shakeButtonRef.current ?? undefined)}
      >
        <span>抖动按钮</span>
      </web-ui-button>
      <web-ui-button data-testid="overview-shake-page" onClick={() => shake()}>
        <span>抖动页面</span>
      </web-ui-button>
    </section>
  )
}
