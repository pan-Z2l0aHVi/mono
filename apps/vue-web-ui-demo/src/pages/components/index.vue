<script setup lang="ts">
import type {
  WebUiButton,
  WebUiCollapse,
  WebUiDialog,
  WebUiDrawer,
  WebUiEditableText,
  WebUiEvent,
  WebUiInput,
  WebUiInputNumber,
  WebUiSegmented,
  WebUiSelect,
  WebUiSlider,
  WebUiSvgDrawLines,
  WebUiSwitch
} from '@greypan/web-ui'
import { imagePreview } from '@greypan/web-ui/components/image-preview'
import { shake } from '@greypan/web-ui/components/shake'
import { toast } from '@greypan/web-ui/components/toast'
import {
  lucideBell,
  lucideCheck,
  lucideCopy,
  lucideHeart,
  lucideImage,
  lucideInfo,
  lucidePencil,
  lucidePlus,
  lucideSearch,
  lucideSettings,
  lucideSparkles,
  lucideTrash2
} from '@greypan/web-ui/icons'
import { ref } from 'vue'

definePage({
  meta: { title: 'Components' }
})

const AVATAR_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Crect width='96' height='96' fill='%234f46e5'/%3E%3Ccircle cx='48' cy='42' r='18' fill='%23c7d2fe'/%3E%3Ccircle cx='48' cy='86' r='26' fill='%23a5b4fc'/%3E%3C/svg%3E"

const gradientImage = (label: string, from: string, to: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="640"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="960" height="640" fill="url(#g)"/><text x="480" y="336" fill="#fff" font-family="sans-serif" font-size="64" text-anchor="middle">${label}</text></svg>`
  )}`

const PREVIEW_IMAGES = [
  { src: gradientImage('01', '#0a84ff', '#5e5ce6'), alt: 'Preview 1' },
  { src: gradientImage('02', '#30d158', '#0a84ff'), alt: 'Preview 2' }
]

const GROUPED_CARD_VALUE = '6222021234567890'
const ELLIPSIS_TEXT = 'very-long-component-filename-2026.tsx'

const inputValue = ref('')
const numberValue = ref(5)
const selectValue = ref('vue')
const switchChecked = ref(true)
const sliderValue = ref(40)
const segmentedValue = ref('day')
const collapseOpen = ref(false)
const editableValue = ref<string | null>(null)
const dialogOpen = ref(false)
const drawerOpen = ref(false)

const svgLinesRef = ref<WebUiSvgDrawLines | null>(null)
const shakeButtonRef = ref<WebUiButton | null>(null)

function onInputChange(event: WebUiEvent<WebUiInput, 'input'>) {
  inputValue.value = event.currentTarget.value
}

function onNumberChange(event: WebUiEvent<WebUiInputNumber, 'change'>) {
  numberValue.value = event.currentTarget.value
}

function onSelectChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  selectValue.value = event.currentTarget.value
}

function onSwitchChange(event: WebUiEvent<WebUiSwitch, 'change'>) {
  switchChecked.value = event.currentTarget.checked
}

function onSliderInput(event: WebUiEvent<WebUiSlider, 'input'>) {
  sliderValue.value = event.currentTarget.value
}

function onSegmentedInput(event: WebUiEvent<WebUiSegmented, 'input'>) {
  segmentedValue.value = event.currentTarget.value
}

function onCollapseOpenChange(event: WebUiEvent<WebUiCollapse, 'open-change'>) {
  collapseOpen.value = event.detail.open
}

function onEditableChange(event: WebUiEvent<WebUiEditableText, 'change'>) {
  editableValue.value = event.currentTarget.value
}

function onDialogOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  dialogOpen.value = event.detail.open
}

function onDrawerOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  drawerOpen.value = event.detail.open
}

function triggerToast() {
  toast.success('操作成功', { message: '全局通知已触发' })
}

function triggerPreview() {
  imagePreview({ images: PREVIEW_IMAGES })
}

function triggerShake() {
  shake(shakeButtonRef.value ?? undefined)
}

function replaySvgLines() {
  svgLinesRef.value?.replay()
}
</script>

<template>
  <div data-testid="components-overview" aria-label="组件总览" class="mt-6 flex flex-wrap items-center gap-4">
    <!-- Button & ButtonGroup -->
    <web-ui-button data-overview-component="button" variant="primary">主要按钮</web-ui-button>
    <web-ui-button variant="secondary">次要按钮</web-ui-button>
    <web-ui-button variant="ghost">幽灵按钮</web-ui-button>
    <web-ui-button variant="danger">危险按钮</web-ui-button>
    <web-ui-button variant="glass">玻璃按钮</web-ui-button>
    <web-ui-button variant="primary" loading>加载中</web-ui-button>
    <web-ui-button variant="secondary" disabled>禁用</web-ui-button>
    <web-ui-button variant="secondary" icon aria-label="新增">
      <web-ui-icon :icon="lucidePlus"></web-ui-icon>
    </web-ui-button>
    <web-ui-button-group>
      <web-ui-button variant="secondary">左</web-ui-button>
      <web-ui-button variant="secondary">中</web-ui-button>
      <web-ui-button variant="secondary">右</web-ui-button>
    </web-ui-button-group>

    <!-- Icon -->
    <web-ui-icon
      data-overview-component="icon"
      :icon="lucideSparkles"
      :size="20"
      class="text-(--wui-color-accent)"
    ></web-ui-icon>
    <web-ui-icon :icon="lucideHeart" :size="20"></web-ui-icon>
    <web-ui-icon :icon="lucideSettings" :size="24"></web-ui-icon>

    <!-- Input -->
    <web-ui-input
      data-overview-component="input"
      class="w-48"
      placeholder="输入文本"
      clearable
      :value="inputValue"
      @input="onInputChange"
    >
      <web-ui-icon slot="prefix" :icon="lucideSearch" :size="16"></web-ui-icon>
    </web-ui-input>
    <web-ui-input class="w-40" variant="secondary" value="只读示例" readonly></web-ui-input>
    <web-ui-input class="w-40" variant="ghost" value="禁用输入" disabled></web-ui-input>

    <!-- Textarea -->
    <web-ui-textarea
      data-overview-component="textarea"
      class="w-56"
      :rows="2"
      placeholder="多行输入"
      clearable
    ></web-ui-textarea>
    <web-ui-textarea class="w-48" :rows="2" value="禁用多行" disabled></web-ui-textarea>

    <!-- InputNumber -->
    <web-ui-input-number
      data-overview-component="input-number"
      :value="numberValue"
      :min="0"
      :max="20"
      @change="onNumberChange"
    ></web-ui-input-number>
    <web-ui-input-number :value="10" disabled></web-ui-input-number>

    <!-- Select & Option -->
    <web-ui-select
      data-overview-component="select"
      class="w-40"
      :value="selectValue"
      aria-label="选择框架"
      @change="onSelectChange"
    >
      <web-ui-option value="react" label="React">React</web-ui-option>
      <web-ui-option value="vue" label="Vue">Vue</web-ui-option>
      <web-ui-option value="lit" label="Lit">Lit</web-ui-option>
    </web-ui-select>
    <web-ui-select class="w-36" value="lit" disabled aria-label="禁用选择">
      <web-ui-option value="lit" label="Lit">Lit</web-ui-option>
    </web-ui-select>

    <!-- Autocomplete -->
    <web-ui-autocomplete
      data-overview-component="autocomplete"
      class="w-44"
      placeholder="输入联想"
      aria-label="自动补全"
    >
      <web-ui-option value="TypeScript" label="TypeScript">TypeScript</web-ui-option>
      <web-ui-option value="Tailwind CSS" label="Tailwind CSS">Tailwind CSS</web-ui-option>
      <web-ui-option value="Turborepo" label="Turborepo">Turborepo</web-ui-option>
    </web-ui-autocomplete>

    <!-- Switch -->
    <web-ui-switch
      data-overview-component="switch"
      :checked="switchChecked"
      aria-label="启用开关"
      @change="onSwitchChange"
    ></web-ui-switch>
    <web-ui-switch aria-label="关闭开关"></web-ui-switch>
    <web-ui-switch checked disabled aria-label="禁用开关"></web-ui-switch>

    <!-- Slider -->
    <web-ui-slider
      data-overview-component="slider"
      class="w-40"
      :value="sliderValue"
      :min="0"
      :max="100"
      aria-label="数值滑块"
      @input="onSliderInput"
    ></web-ui-slider>
    <web-ui-slider class="w-32" :value="70" disabled aria-label="禁用滑块"></web-ui-slider>

    <!-- Radio & RadioGroup -->
    <web-ui-radio-group data-overview-component="radio" name="overview-radio" direction="horizontal">
      <web-ui-radio value="a" checked>选项 A</web-ui-radio>
      <web-ui-radio value="b">选项 B</web-ui-radio>
      <web-ui-radio value="c" disabled>禁用</web-ui-radio>
    </web-ui-radio-group>

    <!-- Checkbox & CheckboxGroup -->
    <web-ui-checkbox-group data-overview-component="checkbox" name="overview-checkbox" direction="horizontal">
      <web-ui-checkbox value="a" checked>已选</web-ui-checkbox>
      <web-ui-checkbox value="b">未选</web-ui-checkbox>
      <web-ui-checkbox value="c" disabled>禁用</web-ui-checkbox>
    </web-ui-checkbox-group>

    <!-- Segmented & SegmentedTrigger -->
    <web-ui-segmented
      data-overview-component="segmented"
      aria-label="周期切换"
      :value="segmentedValue"
      @input="onSegmentedInput"
    >
      <web-ui-segmented-trigger value="day">日</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="week">周</web-ui-segmented-trigger>
      <web-ui-segmented-trigger value="month">月</web-ui-segmented-trigger>
    </web-ui-segmented>

    <!-- Collapse -->
    <web-ui-collapse
      data-overview-component="collapse"
      class="w-52"
      :open="collapseOpen"
      @open-change="onCollapseOpenChange"
    >
      <web-ui-button variant="secondary" full>折叠面板</web-ui-button>
      <div slot="content" class="px-3 py-2 text-sm text-(--wui-color-text-secondary)">可展开内容区域</div>
    </web-ui-collapse>

    <!-- EditableText -->
    <web-ui-editable-text
      data-overview-component="editable-text"
      :value="editableValue ?? '点击就地编辑'"
      aria-label="可编辑文本"
      @change="onEditableChange"
    ></web-ui-editable-text>

    <!-- Empty -->
    <web-ui-empty data-overview-component="empty" title="暂无数据"></web-ui-empty>

    <!-- GroupedText -->
    <web-ui-grouped-text
      data-overview-component="grouped-text"
      class="font-mono text-sm"
      :value="GROUPED_CARD_VALUE"
      groups="card"
    ></web-ui-grouped-text>

    <!-- MiddleEllipsis -->
    <web-ui-middle-ellipsis
      data-overview-component="middle-ellipsis"
      class="w-44 text-sm"
      :text="ELLIPSIS_TEXT"
    ></web-ui-middle-ellipsis>

    <!-- SVGDrawLines -->
    <button
      type="button"
      data-overview-component="svg-draw-lines"
      aria-label="重播线条动画"
      class="inline-flex cursor-pointer items-center justify-center rounded-xl border border-(--wui-color-border) bg-transparent p-2 text-(--wui-color-accent)"
      @click="replaySvgLines"
    >
      <web-ui-svg-draw-lines ref="svgLinesRef" :duration="900">
        <svg
          viewBox="0 0 24 24"
          width="28"
          height="28"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M4 12 L10 18 L20 6"></path>
        </svg>
      </web-ui-svg-draw-lines>
    </button>

    <!-- Avatar -->
    <web-ui-avatar data-overview-component="avatar" :src="AVATAR_SVG" alt="Grey" :size="36"></web-ui-avatar>
    <web-ui-avatar alt="Web UI" :size="36"></web-ui-avatar>

    <!-- Badge -->
    <web-ui-badge data-overview-component="badge" :count="5">
      <web-ui-button variant="secondary">消息</web-ui-button>
    </web-ui-badge>
    <web-ui-badge :count="99">
      <web-ui-icon :icon="lucideBell" :size="22"></web-ui-icon>
    </web-ui-badge>
    <web-ui-badge dot>
      <web-ui-avatar :src="AVATAR_SVG" alt="Grey" :size="32"></web-ui-avatar>
    </web-ui-badge>

    <!-- Dialog -->
    <web-ui-button data-testid="overview-dialog-trigger" variant="secondary" @click="dialogOpen = true"
      >对话框</web-ui-button
    >
    <web-ui-dialog
      data-overview-component="dialog"
      :open="dialogOpen"
      heading="确认操作"
      @open-change="onDialogOpenChange"
    >
      <p class="m-0 text-sm">这是一条用于视觉与交互自检的对话框示例。</p>
      <web-ui-button slot="footer" full variant="secondary" @click="dialogOpen = false">取消</web-ui-button>
      <web-ui-button slot="footer" full variant="primary" @click="dialogOpen = false">确认</web-ui-button>
    </web-ui-dialog>

    <!-- Drawer -->
    <web-ui-button variant="secondary" @click="drawerOpen = true">抽屉</web-ui-button>
    <web-ui-drawer
      data-overview-component="drawer"
      :open="drawerOpen"
      placement="right"
      heading="抽屉面板"
      @open-change="onDrawerOpenChange"
    >
      <p class="m-0 text-sm">侧滑抽屉内容区域。</p>
      <web-ui-button slot="footer" full variant="secondary" @click="drawerOpen = false">关闭</web-ui-button>
    </web-ui-drawer>

    <!-- Tooltip -->
    <web-ui-tooltip data-overview-component="tooltip" content="悬停文字提示" portal>
      <web-ui-button variant="secondary">
        <web-ui-icon slot="prefix" :icon="lucideInfo" :size="15"></web-ui-icon>
        提示
      </web-ui-button>
    </web-ui-tooltip>

    <!-- Popover -->
    <web-ui-popover data-overview-component="popover">
      <web-ui-button slot="trigger" variant="secondary">弹出层</web-ui-button>
      <div class="text-sm">轻量富内容弹出层</div>
    </web-ui-popover>

    <!-- Dropdown + DropdownHeader / DropdownItem / DropdownDivider -->
    <web-ui-dropdown data-overview-component="dropdown">
      <web-ui-button slot="trigger" variant="secondary">下拉菜单</web-ui-button>
      <web-ui-dropdown-header>操作</web-ui-dropdown-header>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" :icon="lucidePencil" :size="14"></web-ui-icon>
        编辑
      </web-ui-dropdown-item>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" :icon="lucideCopy" :size="14"></web-ui-icon>
        复制
      </web-ui-dropdown-item>
      <web-ui-dropdown-divider></web-ui-dropdown-divider>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" :icon="lucideTrash2" :size="14"></web-ui-icon>
        删除
      </web-ui-dropdown-item>
    </web-ui-dropdown>

    <!-- ContextMenu -->
    <web-ui-context-menu data-overview-component="context-menu">
      <div
        class="flex h-9 items-center rounded-xl border border-dashed border-(--wui-color-border) px-3 text-sm text-(--wui-color-text-secondary)"
      >
        右键菜单区域
      </div>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" :icon="lucideCopy" :size="14"></web-ui-icon>
        复制
      </web-ui-dropdown-item>
      <web-ui-dropdown-divider></web-ui-dropdown-divider>
      <web-ui-dropdown-item>
        <web-ui-icon slot="prefix" :icon="lucideTrash2" :size="14"></web-ui-icon>
        删除
      </web-ui-dropdown-item>
    </web-ui-context-menu>

    <!-- Toast -->
    <web-ui-button data-overview-component="toast" variant="secondary" @click="triggerToast">
      <web-ui-icon slot="prefix" :icon="lucideCheck" :size="15"></web-ui-icon>
      通知
    </web-ui-button>

    <!-- ImagePreview -->
    <web-ui-button data-overview-component="image-preview" variant="secondary" @click="triggerPreview">
      <web-ui-icon slot="prefix" :icon="lucideImage" :size="15"></web-ui-icon>
      图片预览
    </web-ui-button>

    <!-- Shake -->
    <web-ui-button ref="shakeButtonRef" data-overview-component="shake" variant="secondary" @click="triggerShake">
      抖动
    </web-ui-button>

    <!-- Spinner -->
    <web-ui-spinner data-overview-component="spinner" :size="16"></web-ui-spinner>
    <web-ui-spinner :size="24"></web-ui-spinner>
    <web-ui-spinner :size="32"></web-ui-spinner>

    <!-- Progress -->
    <web-ui-progress
      data-overview-component="progress"
      class="w-36"
      :value="35"
      aria-label="进度 35%"
    ></web-ui-progress>
    <web-ui-progress class="w-36" :value="82" aria-label="进度 82%"></web-ui-progress>
  </div>
</template>
