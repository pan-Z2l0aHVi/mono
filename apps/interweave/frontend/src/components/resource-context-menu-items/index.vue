<script setup lang="ts">
import { icOutlineContentCopy } from '@greypan/icons/ic'
import {
  lucideArrowDownToLine,
  lucideDownload,
  lucideExternalLink,
  lucideImage,
  lucideInfo,
  lucidePenLine,
  lucideRefreshCw
} from '@greypan/icons/lucide'
import { octiconTrash16 } from '@greypan/icons/octicon'
import { pepiconsPopHashCircle } from '@greypan/icons/pepicons-pop'
import { uixHashtagPlus } from '@greypan/icons/uix'
import { computed } from 'vue'

import type { ResourceSourceView, ResourceView } from '@/stores/library'
import { arrowUpRight } from '@/utils/library/icons'
import {
  availableFileSource,
  canCopyResource,
  convertibleUrlSource,
  copyableSource,
  copyLocationLabel,
  downloadableUrlSource,
  fileManagerIcon,
  fileManagerLabel,
  primarySource,
  unavailableResourceSource,
  wallpaperCapableResource
} from '@/utils/library/presentation'

import SystemAppIcon from '../system-app-icon/index.vue'

const props = withDefaults(
  defineProps<{
    resource: ResourceView | null
    batchCount?: number
    batchAvailableCount?: number
    defaultOpenWithName: string | null
    defaultOpenWithIconUrl: string | null
    fileManagerIconUrl: string | null
    copyShortcutHint?: string
    showRecover?: boolean
    tagsTestId?: string
    convertingResourceIds?: string[]
    replacingSourceIds?: string[]
  }>(),
  {
    batchCount: 0,
    batchAvailableCount: 0,
    copyShortcutHint: undefined,
    showRecover: true,
    tagsTestId: undefined,
    convertingResourceIds: () => [],
    replacingSourceIds: () => []
  }
)

const emit = defineEmits<{
  detail: [resource: ResourceView]
  openDefault: [resource: ResourceView]
  showInFileManager: [source: ResourceSourceView]
  copy: [resource: ResourceView]
  download: [resource: ResourceView]
  convertToLocal: [resource: ResourceView]
  copyLocation: [source: ResourceSourceView]
  setWallpaper: [resource: ResourceView]
  startRename: [resource: ResourceView]
  replaceSource: [source: ResourceSourceView]
  recover: [source: ResourceSourceView]
  editTags: [resource: ResourceView]
  batchAddTags: []
  batchRemoveTags: []
  delete: [resource: ResourceView | null]
}>()

const isBatch = computed(() => props.batchCount > 0)
const showBatchTags = computed(() => isBatch.value && props.batchAvailableCount > 0)
const openWithMenuLabel = computed(() => '打开方式')
const defaultOpenWithAppLabel = computed(() => '系统默认应用')
const copyMenuLabel = computed(() => '拷贝')
const deleteMenuLabel = computed(() => (isBatch.value ? '批量删除' : '删除'))
const copySource = computed(() => copyableSource(props.resource))
const canCopy = computed(() => canCopyResource(props.resource))
const downloadSource = computed(() => downloadableUrlSource(props.resource))
const convertToLocalSource = computed(() => convertibleUrlSource(props.resource))
const isConvertDisabled = computed(
  () =>
    isBatch.value ||
    Boolean(props.resource && props.convertingResourceIds.includes(props.resource.id)) ||
    Boolean(convertToLocalSource.value && props.replacingSourceIds.includes(convertToLocalSource.value.id))
)
const fileSource = computed(() => availableFileSource(props.resource))
const primarySrc = computed(() => (props.resource ? primarySource(props.resource) : null))
const unavailableSource = computed(() => (props.showRecover ? unavailableResourceSource(props.resource) : null))
const canSetWallpaper = computed(() => Boolean(wallpaperCapableResource(props.resource)))
</script>

<template>
  <!--
    必须保留外层 <div class="contents" slot="context-menu-hidden"> 作为 <web-ui-context-menu> 的直接子节点：
    menu 开关搬运整块子树时才不会把 v-if 注释锚点弄丢（详见 ResourceList.vue 说明）。
  -->
  <div class="contents" slot="context-menu-hidden">
    <web-ui-dropdown-item v-if="resource" :disabled="isBatch" @click="!isBatch && emit('detail', resource)">
      <web-ui-icon slot="prefix" :icon="lucideInfo" :size="14" />
      详情
    </web-ui-dropdown-item>
    <web-ui-dropdown-item v-if="resource?.available" submenu :disabled="isBatch">
      <web-ui-icon slot="prefix" :icon="arrowUpRight" :size="14" />
      {{ openWithMenuLabel }}
      <web-ui-dropdown-item :disabled="isBatch" @click="!isBatch && emit('openDefault', resource)">
        <SystemAppIcon :icon-url="defaultOpenWithIconUrl" :fallback-icon="lucideExternalLink" />
        {{ defaultOpenWithName || defaultOpenWithAppLabel }}
      </web-ui-dropdown-item>
      <web-ui-dropdown-item
        v-if="fileSource"
        :disabled="isBatch"
        @click="!isBatch && emit('showInFileManager', fileSource)"
      >
        <SystemAppIcon :icon-url="fileManagerIconUrl" :fallback-icon="fileManagerIcon()" />
        {{ fileManagerLabel() }}
      </web-ui-dropdown-item>
    </web-ui-dropdown-item>
    <web-ui-dropdown-item v-if="canCopy" :disabled="isBatch" @click="!isBatch && emit('copy', resource!)">
      <web-ui-icon slot="prefix" :icon="icOutlineContentCopy" :size="14" />
      {{ copyMenuLabel }}
      <span
        v-if="copyShortcutHint"
        slot="suffix"
        data-menu-shortcut
        class="ml-4 font-mono text-xs text-(--wui-color-text-tertiary)"
        style="font-size: 12px"
        >{{ copyShortcutHint }}</span
      >
    </web-ui-dropdown-item>
    <web-ui-dropdown-item v-if="downloadSource" :disabled="isBatch" @click="!isBatch && emit('download', resource!)">
      <web-ui-icon slot="prefix" :icon="lucideDownload" :size="14" />
      下载
    </web-ui-dropdown-item>
    <web-ui-dropdown-item
      v-if="convertToLocalSource"
      :disabled="isConvertDisabled"
      @click="!isConvertDisabled && emit('convertToLocal', resource!)"
    >
      <web-ui-icon slot="prefix" :icon="lucideArrowDownToLine" :size="14" />
      转换到本地文件
    </web-ui-dropdown-item>
    <web-ui-dropdown-item v-if="copySource" :disabled="isBatch" @click="!isBatch && emit('copyLocation', copySource)">
      <web-ui-icon slot="prefix" :icon="icOutlineContentCopy" :size="14" />
      {{ copyLocationLabel(copySource) }}
    </web-ui-dropdown-item>
    <web-ui-dropdown-item
      v-if="canSetWallpaper"
      :disabled="isBatch"
      @click="!isBatch && emit('setWallpaper', resource!)"
    >
      <web-ui-icon slot="prefix" :icon="lucideImage" :size="14" />
      设为桌面壁纸
    </web-ui-dropdown-item>
    <web-ui-dropdown-divider v-if="resource" />
    <web-ui-dropdown-item v-if="resource" :disabled="isBatch" @click="!isBatch && emit('startRename', resource)">
      <web-ui-icon slot="prefix" :icon="lucidePenLine" :size="14" />
      重命名
    </web-ui-dropdown-item>
    <web-ui-dropdown-item
      v-if="resource && primarySrc"
      :disabled="isBatch"
      @click="!isBatch && emit('replaceSource', primarySrc)"
    >
      <web-ui-icon slot="prefix" :icon="lucideRefreshCw" :size="14" />
      更换资源
    </web-ui-dropdown-item>
    <web-ui-dropdown-item
      v-if="resource && !resource.available && unavailableSource"
      :disabled="isBatch"
      @click="!isBatch && emit('recover', unavailableSource)"
    >
      <web-ui-icon slot="prefix" :icon="lucideRefreshCw" :size="14" />
      找回资源
    </web-ui-dropdown-item>
    <web-ui-dropdown-item
      v-if="!isBatch && resource?.available"
      :data-testid="tagsTestId"
      @click="emit('editTags', resource)"
    >
      <web-ui-icon slot="prefix" :icon="pepiconsPopHashCircle" :size="14" />
      标签
    </web-ui-dropdown-item>
    <web-ui-dropdown-item v-if="showBatchTags" data-testid="ctx-batch-add-tags" @click="emit('batchAddTags')">
      <web-ui-icon slot="prefix" :icon="uixHashtagPlus" :size="14" />
      批量添加标签
    </web-ui-dropdown-item>
    <web-ui-dropdown-item v-if="showBatchTags" data-testid="ctx-batch-remove-tags" @click="emit('batchRemoveTags')">
      <web-ui-icon slot="prefix" :icon="pepiconsPopHashCircle" :size="14" />
      批量移除标签
    </web-ui-dropdown-item>
    <web-ui-dropdown-divider v-if="resource || isBatch" />
    <web-ui-dropdown-item
      v-if="resource || isBatch"
      style="--wui-icon-color: var(--wui-color-danger); color: var(--wui-color-danger)"
      @click="emit('delete', resource)"
    >
      <web-ui-icon slot="prefix" :icon="octiconTrash16" />
      {{ deleteMenuLabel }}
    </web-ui-dropdown-item>
  </div>
</template>
