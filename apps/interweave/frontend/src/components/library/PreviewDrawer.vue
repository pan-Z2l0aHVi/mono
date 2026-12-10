<script setup lang="ts">
import type { WebUiDrawer, WebUiEvent } from '@greypan/web-ui'
import { hugeiconsNoInternet, lucideArrowRight, lucideExternalLink, lucideInfo } from '@greypan/web-ui/icons'
import { computed, onBeforeUnmount, ref } from 'vue'

import ConvergeButton from '@/components/ConvergeButton.vue'
import type { ResourceSourceView, ResourceView } from '@/stores/library'

import { useDefaultOpenWith } from './openWith'
import { copyableSource, resourceIcon, unavailableResourceIcon } from './presentation'
import PreviewCode from './PreviewCode.vue'
import PreviewImage from './PreviewImage.vue'
import PreviewImageControls from './PreviewImageControls.vue'
import PreviewMarkdown from './PreviewMarkdown.vue'
import PreviewMoreMenu from './PreviewMoreMenu.vue'
import { createPreviewSession } from './previewSession'
import ResourceThumbnail from './ResourceThumbnail.vue'
import { useVideoPreviewShortcuts } from './useVideoPreviewShortcuts'
import { useVideoThumbnailBackfill } from './useVideoThumbnailBackfill'

const props = defineProps<{
  open: boolean
  resource: ResourceView | null
  mobile: boolean
  /** markdown 链接点击的出口：交系统浏览器打开（WebView 不自行导航）。 */
  openExternal: (target: string) => Promise<void>
  /** 视频播放首帧机会性回填出口；缺省时回退直接 POST。 */
  saveThumbnail?: ((thumbnailUrl: string, jpeg: Blob) => Promise<boolean | void>) | null
  /** 解析「打开方式」默认应用显示名；缺省时回落通用文案。 */
  resolveDefaultOpenWith?: (resource: ResourceView) => Promise<string>
  /** 「打开方式」默认应用的真实图标（PNG data URL）；null 时回落抽象图标。 */
  resolveDefaultOpenWithIcon?: (resource: ResourceView) => Promise<string | null>
  /** 系统文件管理器的真实图标（PNG data URL）；null 时回落抽象图标。 */
  fileManagerIconUrl?: string | null
}>()

const recoverResourceLabel = computed(() => '找回资源')
const openInBrowserLabel = computed(() => '在浏览器中打开')

const emit = defineEmits<{
  'update:open': [value: boolean]
  recover: [source: ResourceSourceView]
  detail: [resource: ResourceView]
  showInFileManager: [source: ResourceSourceView]
  copy: [resource: ResourceView]
  copyLocation: [source: ResourceSourceView]
}>()

const { defaultOpenWithName, defaultOpenWithIconUrl } = useDefaultOpenWith(
  () => props.open,
  () => props.resource,
  res => props.resolveDefaultOpenWith?.(res) ?? Promise.resolve(''),
  res => props.resolveDefaultOpenWithIcon?.(res) ?? Promise.resolve(null)
)

const placement = computed(() => (props.mobile ? 'bottom' : 'right'))
const drawerRef = ref<WebUiDrawer | null>(null)
const videoRef = ref<HTMLVideoElement | null>(null)
const session = createPreviewSession(
  {
    open: () => props.open,
    resource: () => props.resource
  },
  {
    openExternal: target => props.openExternal(target)
  }
)
const state = session.state
const isDocumentMode = computed(
  () => state.value.kind === 'text' || state.value.kind === 'markdown' || state.value.kind === 'code'
)
const openInDefaultAppLabel = computed(() =>
  defaultOpenWithName.value ? `使用 ${defaultOpenWithName.value} 打开` : '在系统默认应用中打开'
)
const emptyExternalActionLabel = computed(() =>
  state.value.kind === 'empty' && state.value.reason === 'embed-blocked'
    ? openInBrowserLabel.value
    : openInDefaultAppLabel.value
)
const moreMenuSource = computed(() => {
  if (!props.resource || state.value.kind === 'closed') return null
  if (state.value.kind === 'empty' && !state.value.canOpenExternal) return null
  return copyableSource(props.resource)
})
const failedPreviewAction = computed(() => {
  const resource = props.resource
  const source = session.source.value
  if (!resource || !source) return null
  if (!resource.available && source.type === 'file') {
    return {
      label: recoverResourceLabel.value,
      run: () => emit('recover', source)
    }
  }
  if (!source.location) return null
  return {
    label: openInDefaultAppLabel.value,
    run: () => props.openExternal(source.location)
  }
})

/*
 * 图像预览的玻璃控制组（缩小/放大、逆/顺时针旋转、复原）。控制状态读 PreviewImage
 * 暴露的响应式布尔：mediaKey 换图时组件重建，变换与禁用态随之自然归零。
 */
const previewImageRef = ref<InstanceType<typeof PreviewImage> | null>(null)
const imageCanZoomOut = computed(() => previewImageRef.value?.canZoomOut ?? false)
const imageCanZoomIn = computed(() => previewImageRef.value?.canZoomIn ?? false)
const imagePristine = computed(() => previewImageRef.value?.pristine ?? true)

const videoBackfill = useVideoThumbnailBackfill({
  state,
  source: session.source,
  saveThumbnail: () => props.saveThumbnail
})

useVideoPreviewShortcuts({
  open: () => props.open,
  state,
  drawerRef,
  videoRef
})

onBeforeUnmount(() => {
  videoBackfill.dispose()
  session.dispose()
})

/*
 * web-ui 的 `open-change` 是 bubbles + composed 契约：抽屉内部的 tooltip / popover / dropdown
 * 收起时也会派发同名事件并冒泡经过宿主。只认抽屉自己派发的那一份，否则鼠标悬停控制组按钮后
 * 移开（tooltip 收起）会被当成「关闭抽屉」的请求——表现为点一下按钮抽屉就关。
 */
function handleOpenChange(event: WebUiEvent<WebUiDrawer, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  emit('update:open', event.detail.open)
}

function handleMediaLoaded(mediaKey: string, event: Event) {
  session.onMediaLoaded(mediaKey)
  const element = event.target
  if (element instanceof HTMLMediaElement && element.paused) {
    void Promise.resolve(element.play?.()).catch(() => {})
  }
  if (element instanceof HTMLVideoElement) {
    videoBackfill.onVideoLoaded(mediaKey, element)
  }
}

function handleVideoTimeUpdate(mediaKey: string, event: Event) {
  const video = event.target
  if (video instanceof HTMLVideoElement) {
    videoBackfill.onVideoTimeUpdate(mediaKey, video)
  }
}

function handleVideoMetadata(mediaKey: string, event: Event) {
  const video = event.target as HTMLVideoElement
  session.onVideoMetadata(mediaKey, video.videoWidth, video.videoHeight)
}
</script>

<template>
  <!--
    drag zone 取 32px（drawer 自己的默认值是 20px，见 CHANGELOG：曾从 32px 收窄并留了
    「consumer 可覆回 32px+」的口子）。20px 在 720px 宽的 panel 边缘上太窄，拖拽命中率低。
  -->
  <web-ui-drawer
    ref="drawerRef"
    page-shift
    :open="open"
    :placement="placement"
    aria-dialog-label="资源预览"
    draggable
    :drag-handle-only="!mobile"
    fullable
    controlled
    class="mobile:[--wui-drawer-height:80vh] mobile:[--wui-drawer-inset:0px] mobile:[--wui-drawer-radius:28px_28px_0_0] [--wui-drawer-width:max(60vw,320px)] [--wui-drawer-content-padding:0px] [--wui-empty-padding:0px] [--wui-drawer-drag-zone-size:32px]"
    @open-change="handleOpenChange"
  >
    <!--
      open && resource 双重守卫：selectedResource 由行点击即赋值，而 previewOpen 仍是 false，
      此时 dialog 是 display:none。加上 state.kind !== 'closed' && resource 让媒体元素随关闭一并卸载。
    -->
    <div
      v-if="state.kind !== 'closed' && resource"
      class="min-h-0 rounded-[var(--wui-drawer-radius,28px)]"
      :class="
        isDocumentMode
          ? 'min-h-full w-full'
          : 'grid h-full w-full grid-rows-[minmax(0,1fr)] overflow-hidden mobile:h-(--wui-drawer-height)'
      "
    >
      <div v-if="state.kind === 'empty'" class="min-h-0 overflow-y-auto">
        <div class="grid min-h-full place-items-center">
          <web-ui-empty :size="72" :title="state.title" :description="state.description">
            <web-ui-icon
              slot="icon"
              :icon="
                state.reason === 'embed-blocked'
                  ? hugeiconsNoInternet
                  : !resource.available || state.reason === 'source-unavailable'
                    ? unavailableResourceIcon(resource.kind, state.source)
                    : resourceIcon(resource.kind)
              "
              :size="40"
            />
            <ConvergeButton
              v-if="state.canRecover && state.source"
              slot="action"
              variant="primary"
              @click="emit('recover', state.source)"
            >
              <template #suffix>
                <web-ui-icon :icon="lucideArrowRight" :size="16" />
              </template>
              {{ recoverResourceLabel }}
            </ConvergeButton>
            <ConvergeButton
              v-else-if="state.canOpenExternal && state.externalTarget"
              slot="action"
              variant="primary"
              @click="openExternal(state.externalTarget)"
            >
              <template #suffix>
                <web-ui-icon :icon="lucideArrowRight" :size="16" />
              </template>
              {{ emptyExternalActionLabel }}
            </ConvergeButton>
          </web-ui-empty>
        </div>
      </div>

      <div v-else-if="state.kind === 'image'" class="relative min-h-0 overflow-hidden">
        <web-ui-empty
          v-if="state.status === 'failed'"
          :size="72"
          title="无法显示这张图像"
          description="文件可能已被移动、损坏或格式不受支持，可尝试找回或在默认应用中打开。"
        >
          <web-ui-icon slot="icon" :icon="unavailableResourceIcon(resource.kind, session.source.value)" :size="40" />
          <ConvergeButton v-if="failedPreviewAction" slot="action" variant="primary" @click="failedPreviewAction.run()">
            <template #suffix>
              <web-ui-icon :icon="lucideArrowRight" :size="16" />
            </template>
            {{ failedPreviewAction.label }}
          </ConvergeButton>
        </web-ui-empty>
        <PreviewImage
          v-else
          ref="previewImageRef"
          :key="state.mediaKey"
          :src="state.src"
          :alt="resource.title"
          :class="{ invisible: state.status === 'loading' }"
          @load="session.onMediaLoaded(state.mediaKey)"
          @error="session.onMediaError(state.mediaKey)"
        />
        <PreviewImageControls
          v-if="state.status !== 'failed'"
          :mobile="mobile"
          :can-zoom-out="imageCanZoomOut"
          :can-zoom-in="imageCanZoomIn"
          :pristine="imagePristine"
          @zoom-out="previewImageRef?.zoomOut()"
          @zoom-in="previewImageRef?.zoomIn()"
          @rotate="previewImageRef?.rotateBy($event)"
          @reset="previewImageRef?.reset()"
        />
        <div
          v-if="state.status === 'loading'"
          class="absolute inset-0 grid place-items-center"
          role="status"
          aria-label="正在加载预览"
        >
          <web-ui-spinner :size="28" />
        </div>
      </div>

      <div v-else-if="state.kind === 'video'" class="relative min-h-0 overflow-hidden">
        <div class="relative grid size-full place-items-center overflow-hidden">
          <web-ui-empty
            v-if="state.status === 'failed'"
            :size="72"
            title="无法播放这个视频"
            description="文件可能已被移动或编码不受支持，可尝试找回或在默认应用中播放。"
          >
            <web-ui-icon slot="icon" :icon="unavailableResourceIcon(resource.kind, session.source.value)" :size="40" />
            <ConvergeButton
              v-if="failedPreviewAction"
              slot="action"
              variant="primary"
              @click="failedPreviewAction.run()"
            >
              <template #suffix>
                <web-ui-icon :icon="lucideArrowRight" :size="16" />
              </template>
              {{ failedPreviewAction.label }}
            </ConvergeButton>
          </web-ui-empty>
          <video
            v-else
            ref="videoRef"
            :key="state.mediaKey"
            :src="state.src || undefined"
            :aria-label="resource.title"
            aria-keyshortcuts="Space k ArrowLeft ArrowRight j l Home End"
            tabindex="0"
            :class="[state.portrait ? 'h-full w-auto' : 'h-auto w-full', { invisible: state.status === 'loading' }]"
            class="absolute top-1/2 left-1/2 max-w-none -translate-x-1/2 -translate-y-1/2 bg-black focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-(--wui-color-focus-ring,rgb(0_136_255/0.4))"
            controls
            controlslist="nodownload nofullscreen"
            autoplay
            playsinline
            preload="auto"
            @loadedmetadata="handleVideoMetadata(state.mediaKey, $event)"
            @loadeddata="handleMediaLoaded(state.mediaKey, $event)"
            @timeupdate="handleVideoTimeUpdate(state.mediaKey, $event)"
            @error="session.onMediaError(state.mediaKey)"
          ></video>
          <div
            v-if="state.status === 'loading'"
            class="absolute inset-0 grid place-items-center"
            role="status"
            aria-label="正在加载预览"
          >
            <web-ui-spinner :size="28" />
          </div>
        </div>
      </div>

      <div v-else-if="state.kind === 'audio'" class="relative grid min-h-0 place-items-center overflow-hidden p-6">
        <web-ui-empty
          v-if="state.status === 'failed'"
          :size="72"
          title="无法播放这段音频"
          description="文件可能已被移动或编码不受支持，可尝试找回或在默认应用中播放。"
        >
          <web-ui-icon slot="icon" :icon="unavailableResourceIcon(resource.kind, session.source.value)" :size="40" />
          <ConvergeButton v-if="failedPreviewAction" slot="action" variant="primary" @click="failedPreviewAction.run()">
            <template #suffix>
              <web-ui-icon :icon="lucideArrowRight" :size="16" />
            </template>
            {{ failedPreviewAction.label }}
          </ConvergeButton>
        </web-ui-empty>
        <div v-else class="grid w-full max-w-md justify-items-center gap-5">
          <ResourceThumbnail
            class="!size-24 !rounded-3xl"
            :kind="resource.kind"
            detail
            :unavailable="!resource.available"
            :source="session.source.value"
            :media-url="session.source.value?.mediaUrl ?? null"
            :thumbnail-url="session.source.value?.thumbnailUrl ?? null"
          />
          <web-ui-middle-ellipsis
            class="w-full max-w-full text-center text-base font-medium text-(--wui-color-text)"
            :text="resource.title"
            :aria-label="resource.title"
            role="text"
          />
          <audio
            :key="state.mediaKey"
            :src="state.src || undefined"
            class="w-full"
            :class="{ invisible: state.status === 'loading' }"
            controls
            controlslist="nodownload"
            autoplay
            preload="auto"
            @loadeddata="handleMediaLoaded(state.mediaKey, $event)"
            @error="session.onMediaError(state.mediaKey)"
          ></audio>
        </div>
        <div
          v-if="state.status === 'loading'"
          class="absolute inset-0 grid place-items-center"
          role="status"
          aria-label="正在加载预览"
        >
          <web-ui-spinner :size="28" />
        </div>
      </div>

      <div v-else-if="state.kind === 'text' || state.kind === 'markdown' || state.kind === 'code'" class="min-h-full">
        <div
          v-if="state.status === 'loading'"
          class="grid min-h-[calc(100vh-40px)] place-items-center mobile:min-h-(--wui-drawer-height)"
          role="status"
          aria-label="正在加载预览"
        >
          <web-ui-spinner :size="28" />
        </div>
        <div
          v-else-if="state.kind === 'markdown' && state.status === 'failed' && state.fallbackText !== undefined"
          class="p-4 text-sm text-(--wui-color-text-secondary)"
        >
          {{ state.error }}
        </div>
        <web-ui-empty
          v-else-if="state.status === 'failed'"
          :size="72"
          title="无法读取这个文件"
          :description="state.error"
        >
          <web-ui-icon slot="icon" :icon="unavailableResourceIcon(resource.kind, session.source.value)" :size="40" />
          <ConvergeButton v-if="failedPreviewAction" slot="action" variant="primary" @click="failedPreviewAction.run()">
            <template #suffix>
              <web-ui-icon :icon="lucideArrowRight" :size="16" />
            </template>
            {{ failedPreviewAction.label }}
          </ConvergeButton>
        </web-ui-empty>
        <template v-else>
          <div
            v-if="state.notice"
            role="status"
            class="mx-4 mt-4 flex items-center gap-2 rounded-full border border-black/6 bg-[#1b1b20]/[0.035] px-4 py-2.5 text-xs leading-5 text-(--wui-color-text-secondary) dark:border-white/8 dark:bg-white/[0.06]"
          >
            <web-ui-icon :icon="lucideInfo" :size="15" class="shrink-0 text-(--wui-color-text-tertiary)" />
            <span class="min-w-0">{{ state.notice }}</span>
          </div>
          <pre
            v-if="state.kind === 'text'"
            class="m-0 p-4 font-mono text-xs leading-5 whitespace-pre-wrap wrap-break-word"
            >{{ state.text }}</pre>
          <PreviewMarkdown
            v-else-if="state.kind === 'markdown'"
            :nodes="state.nodes"
            :open-link="session.openMarkdownLink"
          />
          <PreviewCode
            v-else
            :code="state.code"
            :highlighted-html="state.highlightedHtml"
            :over-highlight-limit="state.overHighlightLimit"
          />
        </template>
      </div>

      <div v-else-if="state.kind === 'url'" class="relative size-full">
        <!--
          外跳入口与图像控制组同一套放置逻辑：玻璃按钮浮在内容上，桌面右下、移动端水平居中贴底。
          容器 pointer-events-none，只有按钮接收点击，其余区域照常交给 iframe。
        -->
        <div
          data-preview-link
          class="pointer-events-none absolute bottom-4 z-10 flex items-center"
          :class="mobile ? 'left-1/2 -translate-x-1/2' : 'right-15'"
        >
          <web-ui-button class="pointer-events-auto" @click="openExternal(state.src)">
            <web-ui-icon slot="prefix" :icon="lucideExternalLink" :size="14" />
            在浏览器中打开
          </web-ui-button>
        </div>
        <iframe
          :key="state.mediaKey"
          class="size-full border-0 bg-white"
          :class="{ invisible: state.status === 'loading' }"
          :src="state.src || undefined"
          :title="`${resource.title} 网页预览`"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
          referrerpolicy="no-referrer"
          @load="session.onMediaLoaded(state.mediaKey)"
        ></iframe>
        <div
          v-if="state.status === 'loading'"
          class="absolute inset-0 grid place-items-center"
          role="status"
          aria-label="正在加载预览"
        >
          <web-ui-spinner :size="28" />
        </div>
      </div>

      <PreviewMoreMenu
        v-if="moreMenuSource"
        :resource="resource"
        :source="moreMenuSource"
        :default-open-with-name="defaultOpenWithName"
        :default-open-with-icon-url="defaultOpenWithIconUrl"
        :file-manager-icon-url="fileManagerIconUrl"
        @detail="emit('detail', $event)"
        @open-external="openExternal($event)"
        @show-in-file-manager="emit('showInFileManager', $event)"
        @copy="emit('copy', $event)"
        @copy-location="emit('copyLocation', $event)"
      />
    </div>
  </web-ui-drawer>
</template>
