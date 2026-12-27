<script setup lang="ts">
import { akarIconsMoreHorizontal } from '@greypan/icons/akar-icons'
import { icOutlineContentCopy } from '@greypan/icons/ic'
import { lucideDownload, lucideExternalLink, lucideInfo, lucideRotateCw } from '@greypan/icons/lucide'
import type { WebUiDropdown } from '@greypan/web-ui'
import { computed, ref } from 'vue'

import SystemAppIcon from '@/components/system-app-icon/index.vue'
import type { ResourceSourceView, ResourceView } from '@/stores/library'
import { arrowUpRight } from '@/utils/library/icons'
import {
  availableFileSource,
  canCopyResource,
  copyLocationLabel,
  downloadableUrlSource,
  fileManagerIcon,
  fileManagerLabel
} from '@/utils/library/presentation'

const props = defineProps<{
  resource: ResourceView
  source: ResourceSourceView
  defaultOpenWithName: string
  defaultOpenWithIconUrl: string | null
  fileManagerIconUrl?: string | null
  canReload?: boolean
}>()

const emit = defineEmits<{
  detail: [resource: ResourceView]
  openExternal: [target: string]
  showInFileManager: [source: ResourceSourceView]
  copy: [resource: ResourceView]
  download: [resource: ResourceView]
  copyLocation: [source: ResourceSourceView]
  reload: []
}>()

const openWithMenuLabel = computed(() => '打开方式')
const defaultOpenWithAppLabel = computed(() => '系统默认应用')
const moreDropdownRef = ref<WebUiDropdown | null>(null)
const canCopy = computed(() => canCopyResource(props.resource))
const canDownload = computed(() => Boolean(downloadableUrlSource(props.resource)))

function handleDetail() {
  moreDropdownRef.value?.hide?.({ instant: true })
  emit('detail', props.resource)
}

function handleOpenExternal() {
  moreDropdownRef.value?.hide?.()
  if (props.source.location) emit('openExternal', props.source.location)
}

function handleShowInFileManager() {
  moreDropdownRef.value?.hide?.()
  const source = availableFileSource(props.resource)
  if (source) emit('showInFileManager', source)
}

function handleCopy() {
  moreDropdownRef.value?.hide?.()
  emit('copy', props.resource)
}

function handleDownload() {
  moreDropdownRef.value?.hide?.()
  emit('download', props.resource)
}

function handleCopyLocation() {
  moreDropdownRef.value?.hide?.()
  emit('copyLocation', props.source)
}

function handleReload() {
  moreDropdownRef.value?.hide?.()
  emit('reload')
}
</script>

<template>
  <div data-preview-more class="fixed right-4 bottom-4 z-20">
    <web-ui-dropdown ref="moreDropdownRef" placement="top-end">
      <web-ui-button slot="trigger" icon aria-label="更多操作">
        <web-ui-icon :icon="akarIconsMoreHorizontal" />
      </web-ui-button>
      <web-ui-dropdown-item @click="handleDetail">
        <web-ui-icon slot="prefix" :icon="lucideInfo" :size="14" />
        详情
      </web-ui-dropdown-item>
      <web-ui-dropdown-item v-if="canReload" @click="handleReload">
        <web-ui-icon slot="prefix" :icon="lucideRotateCw" :size="14" />
        重新加载
      </web-ui-dropdown-item>
      <web-ui-dropdown-item submenu>
        <web-ui-icon slot="prefix" :icon="arrowUpRight" :size="14" />
        {{ openWithMenuLabel }}
        <web-ui-dropdown-item class="cursor-pointer" @click="handleOpenExternal">
          <SystemAppIcon :icon-url="defaultOpenWithIconUrl" :fallback-icon="lucideExternalLink" />
          {{ defaultOpenWithName || defaultOpenWithAppLabel }}
        </web-ui-dropdown-item>
        <web-ui-dropdown-item v-if="availableFileSource(resource)" @click="handleShowInFileManager">
          <SystemAppIcon :icon-url="fileManagerIconUrl" :fallback-icon="fileManagerIcon()" />
          {{ fileManagerLabel() }}
        </web-ui-dropdown-item>
      </web-ui-dropdown-item>
      <web-ui-dropdown-item v-if="canCopy" @click="handleCopy">
        <web-ui-icon slot="prefix" :icon="icOutlineContentCopy" :size="14" />
        拷贝
      </web-ui-dropdown-item>
      <web-ui-dropdown-item v-if="canDownload" @click="handleDownload">
        <web-ui-icon slot="prefix" :icon="lucideDownload" :size="14" />
        下载
      </web-ui-dropdown-item>
      <web-ui-dropdown-item @click="handleCopyLocation">
        <web-ui-icon slot="prefix" :icon="icOutlineContentCopy" :size="14" />
        {{ copyLocationLabel(source) }}
      </web-ui-dropdown-item>
    </web-ui-dropdown>
  </div>
</template>
