<script setup lang="ts">
import type { WebUiCheckbox, WebUiEditableText, WebUiEvent } from '@greypan/web-ui'
import { computed } from 'vue'

import { MonoDigits } from '@/components/mono-digits'
import type { ResourceDownloadProgress } from '@/composables/download-progress'
import { isPrimaryModifier } from '@/services/runtime'
import type { ResourceView } from '@/stores/library'
import {
  fileExtension,
  formatSize,
  formatDate,
  timestampMilliseconds,
  primarySource,
  resourceKindLabel,
  sourceTypeIcon,
  sourceTypeLabel
} from '@/utils/library/presentation'
import type { NameEditorRef } from '@/utils/library/rename'

import ResourceTag from '../resource-tag/index.vue'
import ResourceThumbnail from '../resource-thumbnail/index.vue'

const props = withDefaults(
  defineProps<{
    resource: ResourceView
    /**
     * 数据下标。虚拟化之后 DOM 顺序不等于列表顺序，方向键、aria-posinset 都按它算。
     * 它同时被渲染成 data-resource-index：父级要从 focusin 事件反查是哪一行拿到了焦点。
     */
    index: number
    /** 列表总条数。aria-setsize 要报它，否则读屏会把长度念成窗口内的行数。 */
    total: number
    mediaUrl: string | null
    /** 服务端缩略图地址；缺省时回退原图/视频捕获（测试与浏览器预览）。 */
    thumbnailUrl?: string | null
    active: boolean
    checked: boolean
    checkedAbove: boolean
    checkedBelow: boolean
    selectionMode: boolean
    editingNameKey: string | null
    editorRef: NameEditorRef
    /**
     * roving tabindex：只有当前活动行是 tab stop，其余是 -1。列表是虚拟化的，只有窗口内的行在
     * DOM 里，逐行 tabindex="0" 的话 Tab 会在窗口边界直接跳出列表，而视觉上还剩几百行——那是
     * 个陷阱。列表用单一 tab stop，方向键在行间移动焦点。
     *
     * 它只管行本身。行内的勾选框与改名编辑器是各自独立的可聚焦元素，不受这个值影响，
     * 两层要分开：把行移出 Tab 序列是为了让「跳过整个列表」和「进列表」这两跳说得清，
     * 不是要把行内控件也一并藏起来。
     */
    tabbable: boolean
    downloadProgress?: ResourceDownloadProgress | null
    /** 是否让缩略图预览按钮参与 Tab 序列（共享组件；library 行由 P 键替代，map 抽屉保留 Tab 可达性）。 */
    thumbnailTabbable?: boolean
  }>(),
  {
    thumbnailTabbable: true
  }
)

const sourcesCountSuffix = computed(() => ' 个来源')
const kindLabel = computed(() => resourceKindLabel(props.resource.kind))

const emit = defineEmits<{
  select: [resource: ResourceView, event?: MouseEvent]
  contextmenu: [resource: ResourceView, event: MouseEvent]
  toggle: [resourceId: string]
  /**
   * 点击图片缩略图请求高清预览。行本身的点击走 select（打开预览抽屉），缩略图是更精确的
   * 意图：在顶层 imagePreview 浮层里看原图，不进入抽屉。非图片或缺媒体地址时缩略图不可点。
   */
  thumbnailPreview: [resource: ResourceView]
  renameChange: [resource: ResourceView, event: WebUiEvent<WebUiEditableText, 'change'>]
  cancelRename: []
}>()

const thumbnailPreviewable = computed(
  () => props.resource.kind === 'image' && props.resource.available && !!props.mediaUrl
)

const source = computed(() => primarySource(props.resource))
const size = computed(() => formatSize(props.resource.sizeBytes))
const downloadProgressLabel = computed(() => {
  const progress = props.downloadProgress
  if (!progress) return ''
  if (progress.percent !== null) return `${progress.percent}%`
  if (progress.bytesWritten > 0) return formatSize(progress.bytesWritten)
  return '下载中'
})
const resourceNameClass = computed(() => [
  'min-w-0 flex-1 text-sm font-medium leading-snug',
  props.resource.available ? 'text-(--wui-color-text)' : 'text-(--wui-color-text-disabled) line-through'
])

// 相邻选中行连成一片：谁挨着同样选中的邻居，就交出那一侧的两个直角。四条分支都写成
// 完整字面量，Tailwind 的扫描器才认得出来（模板拼接出来的类名扫不到）。
const rowRadiusClass = computed(() => {
  if (!props.checked) return 'rounded-[14px]'
  if (props.checkedAbove && props.checkedBelow) return 'rounded-none'
  if (props.checkedAbove) return 'rounded-b-[14px] rounded-t-none'
  if (props.checkedBelow) return 'rounded-t-[14px] rounded-b-none'
  return 'rounded-[14px]'
})

function handleRowMousedown(event: MouseEvent) {
  if (event.button === 0 && isPrimaryModifier(event)) {
    event.preventDefault()
  }
}

function handleChange(_event: WebUiEvent<WebUiCheckbox, 'change'>) {
  emit('toggle', props.resource.id)
}

function handleNameChange(event: WebUiEvent<WebUiEditableText, 'change'>) {
  emit('renameChange', props.resource, event)
}
</script>

<template>
  <!--
    行根元素不必挂测量钩子：virtua 会把每个插槽条目包进它自建的定位包裹层并由 ResizeObserver
    量高，行盒与那层包裹一致。这里再挂一份只是多收一次重复回调。

    tabindex 由 roving 决定（见 props.tabbable），非活动行是 -1：它们仍然可以被 .focus()
    程序化聚焦，只是不再出现在 Tab 序列里。data-resource-index 让父级能从 focusin 反查
    是哪一行拿到了焦点。

    role="listitem" 配 aria-setsize / aria-posinset：虚拟化之后 DOM 里只有窗口内的行，
    不报总条数的话读屏会把列表长度念成十几行，屏幕阅读器用户会以为列表就这么长
    （W3C APG 要求动态加载的集合补这两个属性）。
  -->
  <div
    class="group relative flex w-full min-w-0 items-center gap-3 px-4 mobile:px-2 py-3 transition-[background-color] duration-(--wui-duration-press)"
    :class="[
      rowRadiusClass,
      checked || active ? 'bg-(--wui-color-state-layer-active)' : 'hover:bg-(--wui-color-state-layer-hover)',
      resource.available ? '' : '[&>div]:opacity-60'
    ]"
    data-resource-row
    :data-resource-id="resource.id"
    :data-resource-index="index"
    :data-active="active || checked ? '' : undefined"
    :data-selection-mode="selectionMode ? '' : undefined"
    role="listitem"
    :aria-setsize="total"
    :aria-posinset="index + 1"
    :tabindex="tabbable ? 0 : -1"
    @mousedown="handleRowMousedown"
    @click="emit('select', resource, $event)"
    @contextmenu="emit('contextmenu', resource, $event)"
  >
    <!--
      行默认不画 focus ring（用户裁决：选中态只保留暗底）。页面级规则原本命中
      [tabindex]:not([tabindex='-1'])，由 assets/global.css 的行豁免规则压掉；键盘焦点指示由
      活动行的暗底（active/checked 背景）承担，不在这里补 focus-visible 覆盖——页面规则在
      @layer 外，Tailwind 工具类压不过它（实测过），豁免只能写在同一层的 global.css 里。

      选择模式例外：此时 active 暗底被关掉，行仍可能是唯一 tab stop，所以
      data-selection-mode 让页面规则保留 focus ring，避免键盘焦点凭空消失。

      过渡只列 background-color（与 AppNav 的 navItemClass 同一个理由）：Tailwind 的
      transition-colors 包含 outline-color，行上不再有 ring，但 hover 与选中底色之间的
      补间仍然只需要背景色一项。
    -->
    <web-ui-checkbox
      v-if="selectionMode"
      class="shrink-0"
      :checked="checked"
      :aria-label="`选择「${resource.title}」`"
      @click.stop
      @change="handleChange"
    />

    <button
      v-if="thumbnailPreviewable"
      type="button"
      :tabindex="thumbnailTabbable ? undefined : -1"
      class="grid size-10 shrink-0 cursor-zoom-in place-items-center overflow-hidden rounded-[10px] p-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-(--wui-color-focus-ring)"
      :aria-label="`预览 ${resource.title}`"
      aria-haspopup="dialog"
      @click.stop="emit('thumbnailPreview', resource)"
    >
      <ResourceThumbnail
        :kind="resource.kind"
        :source="source"
        :media-url="mediaUrl"
        :thumbnail-url="thumbnailUrl"
        :unavailable="!resource.available"
      />
    </button>
    <span v-else class="shrink-0">
      <ResourceThumbnail
        :kind="resource.kind"
        :source="source"
        :media-url="mediaUrl"
        :thumbnail-url="thumbnailUrl"
        :unavailable="!resource.available"
      />
    </span>

    <div class="flex min-w-0 flex-1 flex-col gap-1">
      <div class="flex min-w-0 items-center gap-1.5">
        <web-ui-middle-ellipsis
          v-if="editingNameKey !== resource.id"
          :class="resourceNameClass"
          :text="resource.title"
          :aria-label="resource.title"
          role="text"
        />
        <!--
          开启 commit-on-unmount：这一行随时会被虚拟列表回收——离开渲染窗口就整行卸载，行内的
          editable-text 走 disconnectedCallback。它默认的提交只有 Enter / blur 两条：Chromium
          移除会补派 blur、change 照常派发，草稿不丢；WebKit（Safari / iOS）移除**不派发 blur**，
          默认路径什么都不提交，用户打的字随行一起静默消失。

          virtua 的窗口模式没有 keepMounted（只有自建滚动容器的 <Virtualizer> 有），无法强制挂载
          窗口外的下标，所以「行不被回收」这条防线在迁移时没有了。兜底只剩这里：开启后卸载复用
          _commitEditing，与 Enter／blur 是同一份实现，判据是「草稿与进入编辑时的值确实不同」——
          回收一个没改过的编辑行不会凭空产生一次改名。
        -->
        <web-ui-editable-text
          v-else
          commit-on-unmount
          :ref="editorRef"
          :value="resource.title"
          :class="resourceNameClass"
          class="caret-(--wui-color-accent) select-text [-webkit-touch-callout:default]"
          :aria-label="`修改 ${resource.title} 的标题`"
          @click.stop
          @change="handleNameChange"
          @cancel="emit('cancelRename')"
        />
      </div>

      <div class="min-w-0 overflow-x-clip">
        <div
          data-resource-meta-row
          class="resource-meta-row flex flex-wrap items-center gap-y-0.5 text-xs text-(--wui-color-text-secondary)"
        >
          <span v-if="source" data-resource-meta-item class="resource-meta-item inline-flex min-w-0 items-center">
            <span class="inline-flex min-w-0 items-center gap-1">
              <web-ui-icon
                :icon="sourceTypeIcon(source)"
                :size="12"
                class="shrink-0 text-(--wui-color-text-secondary)"
              />
              <span>{{ sourceTypeLabel(source) }}</span>
            </span>
          </span>
          <span v-if="kindLabel" data-resource-meta-item class="resource-meta-item inline-flex min-w-0 items-center">
            <span>{{ kindLabel }}</span>
          </span>
          <span
            v-if="source && fileExtension(source.location)"
            data-resource-meta-item
            class="resource-meta-item inline-flex min-w-0 items-center"
          >
            <span class="max-w-24 truncate" :title="fileExtension(source.location)">{{
              fileExtension(source.location)
            }}</span>
          </span>
          <span v-if="size" data-resource-meta-item class="resource-meta-item inline-flex min-w-0 items-center">
            <MonoDigits :text="size" whole />
          </span>
          <span data-resource-meta-item class="resource-meta-item inline-flex min-w-0 items-center">
            <time :datetime="new Date(timestampMilliseconds(resource.createdAt)).toISOString()"
              ><MonoDigits :text="formatDate(resource.createdAt)"
            /></time>
          </span>
          <span
            v-if="resource.sources.length > 1"
            data-resource-meta-item
            class="resource-meta-item inline-flex min-w-0 items-center"
          >
            <span><MonoDigits :text="resource.sources.length" whole />{{ sourcesCountSuffix }}</span>
          </span>
        </div>
      </div>
    </div>

    <div v-if="resource.tags.length" class="flex min-w-0 max-w-[25%] flex-wrap justify-end gap-1.5">
      <ResourceTag
        v-for="tag in resource.tags"
        :key="tag.id"
        :name="tag.name"
        :color="tag.color"
        :locked="Boolean(tag.protected)"
      />
    </div>

    <web-ui-progress-circle
      v-if="downloadProgress && downloadProgress.percent !== null"
      data-resource-download-progress
      variant="pie"
      :value="downloadProgress.percent"
      value-placement="right"
      :aria-label="`正在下载 ${resource.title}`"
      :aria-valuetext="`${downloadProgress.percent}%`"
      class="shrink-0 [--wui-progress-circle-size:24px] [--wui-progress-circle-gap:6px] [--wui-progress-circle-font-size:12px] [--wui-progress-circle-fill-color:var(--wui-color-accent)]"
    >
      <MonoDigits
        :text="downloadProgressLabel"
        whole
        class="min-w-[4ch] text-right text-xs font-medium text-(--wui-color-accent)"
      />
    </web-ui-progress-circle>
    <span
      v-else-if="downloadProgress"
      data-resource-download-progress
      role="progressbar"
      :aria-label="`正在下载 ${resource.title}`"
      class="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-(--wui-color-accent)"
    >
      <web-ui-spinner :size="20" color="var(--wui-color-accent)" />
      <MonoDigits :text="downloadProgressLabel" whole aria-hidden="true" class="text-right text-xs leading-none" />
    </span>
  </div>
</template>

<style scoped>
.resource-meta-row {
  margin-inline-start: -14px;
}

.resource-meta-item::before {
  content: '·' / '';

  display: inline-block;
  flex-shrink: 0;

  width: 14px;

  color: var(--wui-color-text-tertiary);
  text-align: center;
}
</style>
