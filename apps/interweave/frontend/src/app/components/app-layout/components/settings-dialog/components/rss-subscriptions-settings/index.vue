<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { lucideMinus, lucidePlus, lucideRefreshCw } from '@greypan/icons/lucide'
import type { WebUiSwitch } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { computed, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue'

import RssAddDialog from '@/app/components/app-layout/components/settings-dialog/components/rss-subscriptions-settings/components/rss-add-dialog/index.vue'
import RssRemoveDialog from '@/app/components/app-layout/components/settings-dialog/components/rss-subscriptions-settings/components/rss-remove-dialog/index.vue'
import { MonoDigits } from '@/components/mono-digits'
import ResourceTag from '@/components/resource-tag/index.vue'
import { useListboxSelection } from '@/composables/use-listbox-selection'
import {
  createLibraryRuntime,
  RSSFeedStatus,
  type AddRSSFeedInputDTO,
  type LibraryRuntime,
  type RSSFeedDTO
} from '@/services/library'
import { userMessage } from '@/services/library/user-message'

const props = defineProps<{
  runtime?: LibraryRuntime
}>()

const rt = props.runtime ?? createLibraryRuntime()

const feeds = ref<RSSFeedDTO[]>([])
const loading = ref(false)
const busy = ref(false)
const syncingByFeedId = ref<Record<string, boolean>>({})
const addOpen = ref(false)
const removingFeedId = ref<string | null>(null)
const rootRef = ref<HTMLElement | null>(null)
const dialogTeleportTarget = ref<HTMLElement | null>(null)

type LazyIconautIcons = typeof import('@/utils/library/iconaut-icons')
const rssEmptyIcon = shallowRef<LazyIconautIcons['iconautRssDuotone'] | null>(null)
let rssEmptyIconRequested = false

function ensureRssEmptyIcon() {
  if (rssEmptyIconRequested) return
  rssEmptyIconRequested = true
  void import('@/utils/library/iconaut-icons')
    .then(icons => {
      rssEmptyIcon.value = icons.iconautRssDuotone
    })
    .catch(() => {
      rssEmptyIconRequested = false
    })
}

const {
  listboxRef,
  removeButtonRef,
  selectedId: selectedFeedId,
  handleListboxFocusOut,
  handleListboxKeydown
} = useListboxSelection({ isModalOpen: () => removingFeedId.value !== null })

const selectedFeed = computed(() => feeds.value.find(feed => feed.id === selectedFeedId.value) ?? null)
const removingFeed = computed(() => feeds.value.find(feed => feed.id === removingFeedId.value) ?? null)

watch(feeds, list => {
  if (selectedFeedId.value && !list.some(feed => feed.id === selectedFeedId.value)) {
    selectedFeedId.value = null
  }
})

watch(
  () => !loading.value && feeds.value.length === 0,
  isEmpty => {
    if (isEmpty) ensureRssEmptyIcon()
  },
  { immediate: true }
)

function selectFeed(feed: RSSFeedDTO) {
  selectedFeedId.value = feed.id
}

function handleFeedRowKeydown(index: number, event: KeyboardEvent) {
  if (event.target !== event.currentTarget) return
  const feed = feeds.value[index]
  if (!feed) return

  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    removingFeedId.value = feed.id
    return
  }

  let nextIndex = -1
  if (event.key === 'ArrowDown') {
    nextIndex = index < feeds.value.length - 1 ? index + 1 : -1
  } else if (event.key === 'ArrowUp') {
    nextIndex = index > 0 ? index - 1 : -1
  } else if (event.key === 'Home') {
    nextIndex = 0
  } else if (event.key === 'End') {
    nextIndex = feeds.value.length - 1
  }

  if (nextIndex >= 0 && nextIndex !== index) {
    event.preventDefault()
    const nextFeed = feeds.value[nextIndex]
    if (!nextFeed) return
    selectedFeedId.value = nextFeed.id
    const listbox = (event.currentTarget as HTMLElement).parentElement
    listbox?.querySelectorAll<HTMLElement>('[role="option"]')[nextIndex]?.focus()
  }
}

function upsertFeed(next: RSSFeedDTO) {
  const idx = feeds.value.findIndex(item => item.id === next.id)
  if (idx === -1) {
    feeds.value = [next, ...feeds.value]
  } else {
    const copy = [...feeds.value]
    copy[idx] = next
    feeds.value = copy
  }
}

async function loadFeeds() {
  if (!rt.isAvailable || !rt.rss) return
  loading.value = true
  try {
    feeds.value = await rt.rss.listFeeds()
  } catch (err) {
    toast.error(userMessage(err, '读取 RSS 订阅列表失败'))
  } finally {
    loading.value = false
  }
}

const stopRSSFeedChanged =
  rt.events.onRSSFeedChanged?.(event => {
    if (event.removed) {
      feeds.value = feeds.value.filter(item => item.id !== event.feed.id)
      if (selectedFeedId.value === event.feed.id) selectedFeedId.value = null
      const next = { ...syncingByFeedId.value }
      delete next[event.feed.id]
      syncingByFeedId.value = next
      return
    }
    upsertFeed(event.feed)
    syncingByFeedId.value = {
      ...syncingByFeedId.value,
      [event.feed.id]: event.syncing
    }
  }) ?? (() => {})

onMounted(() => {
  dialogTeleportTarget.value = rootRef.value?.closest('web-ui-dialog') ?? null
  void loadFeeds()
})

onScopeDispose(() => {
  stopRSSFeedChanged()
})

function formatPollInterval(seconds: number): string {
  if (seconds >= 86400) return `每 ${Math.round(seconds / 86400)} 天`
  if (seconds >= 3600) return `每 ${Math.round(seconds / 3600)} 小时`
  return `每 ${Math.max(1, Math.round(seconds / 60))} 分钟`
}

function feedStatusText(feed: RSSFeedDTO): string {
  if (syncingByFeedId.value[feed.id]) return '正在拉取…'
  if (feed.status === RSSFeedStatus.RSSFeedStatusPaused || !feed.enabled) {
    return `已暂停 · ${feed.item_count} 条`
  }
  if (feed.status === RSSFeedStatus.RSSFeedStatusError) {
    return feed.last_error ? `异常：${feed.last_error}` : '拉取异常'
  }
  return `${feed.item_count} 条 · ${formatPollInterval(feed.poll_interval_sec)}`
}

async function handleAddFeed(input: AddRSSFeedInputDTO) {
  if (!rt.rss || busy.value) return
  busy.value = true
  try {
    const created = await rt.rss.addFeed(input)
    upsertFeed(created)
    selectedFeedId.value = created.id
    addOpen.value = false
    toast.success(`已订阅「${created.title || created.feed_url}」`)
  } catch (err) {
    toast.error(userMessage(err, '添加 RSS 订阅失败'))
  } finally {
    busy.value = false
  }
}

async function handleToggleEnabled(feed: RSSFeedDTO, event: Event) {
  if (!rt.rss) return
  const enabled = (event.currentTarget as WebUiSwitch).checked
  try {
    const updated = await rt.rss.setFeedEnabled(feed.id, enabled)
    upsertFeed(updated)
  } catch (err) {
    toast.error(userMessage(err, '切换订阅状态失败'))
  }
}

async function handleRefreshFeed(feed: RSSFeedDTO) {
  if (!rt.rss || syncingByFeedId.value[feed.id]) return
  syncingByFeedId.value = { ...syncingByFeedId.value, [feed.id]: true }
  try {
    const updated = await rt.rss.refreshFeed(feed.id)
    upsertFeed(updated)
    if (updated.status === RSSFeedStatus.RSSFeedStatusError && updated.last_error) {
      toast.error(userMessage(updated.last_error, '拉取订阅源失败'))
    } else {
      toast.success(`已刷新「${updated.title || updated.feed_url}」`)
    }
  } catch (err) {
    toast.error(userMessage(err, '拉取订阅源失败'))
  } finally {
    syncingByFeedId.value = { ...syncingByFeedId.value, [feed.id]: false }
  }
}

async function handleConfirmRemove(payload: { feedId: string; removeUnedited: boolean }) {
  if (!rt.rss || busy.value) return
  busy.value = true
  try {
    await rt.rss.removeFeed(payload.feedId, payload.removeUnedited)
    feeds.value = feeds.value.filter(item => item.id !== payload.feedId)
    if (selectedFeedId.value === payload.feedId) selectedFeedId.value = null
    removingFeedId.value = null
    toast.success('已取消订阅')
  } catch (err) {
    toast.error(userMessage(err, '取消订阅失败'))
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div ref="rootRef" data-rss-subscriptions-settings class="flex min-h-0 min-w-0 flex-1 flex-col">
    <div
      v-if="loading && feeds.length === 0"
      class="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[18px] bg-(--wui-color-surface) px-4 py-8 text-center text-sm text-(--wui-color-text-secondary)"
    >
      正在加载订阅列表…
    </div>

    <div
      v-else-if="feeds.length === 0"
      data-rss-empty-state
      class="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[18px] bg-(--wui-color-surface)"
    >
      <web-ui-empty
        title="尚未添加 RSS 订阅"
        description="支持标准 RSS、Atom 与 JSON Feed；订阅内容会自动识别图片、视频、音频与网页类型。"
        class="my-auto w-full [--wui-empty-min-height:0]"
      >
        <web-ui-icon slot="icon" :icon="rssEmptyIcon ?? undefined" :size="48" aria-hidden="true" />
      </web-ui-empty>
    </div>

    <div
      v-else
      data-rss-feed-list
      class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[18px] bg-(--wui-color-surface)"
    >
      <OverlayScrollbarsComponent
        :options="appScrollbarsOptions"
        class="min-h-0 flex-1 overflow-y-auto [--app-scrollbar-padding-axis:8px]"
      >
        <div
          ref="listboxRef"
          role="listbox"
          aria-label="RSS 订阅列表"
          class="flex flex-col"
          @focusout="handleListboxFocusOut"
          @keydown="handleListboxKeydown"
        >
          <div
            v-for="(feed, index) in feeds"
            :key="feed.id"
            role="option"
            tabindex="0"
            data-rss-feed-row
            :data-active="selectedFeedId === feed.id ? '' : undefined"
            :aria-selected="selectedFeedId === feed.id"
            class="relative box-border flex cursor-default items-center justify-between gap-3 px-4 py-3 transition-colors not-first:before:absolute not-first:before:inset-x-4 not-first:before:top-0 not-first:before:h-px not-first:before:bg-(--interweave-divider) not-first:before:content-['']"
            :class="selectedFeedId === feed.id ? 'bg-(--wui-color-state-layer-active)' : ''"
            @click="selectFeed(feed)"
            @focusin="selectFeed(feed)"
            @keydown="handleFeedRowKeydown(index, $event)"
          >
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <div class="flex min-w-0 items-center gap-2">
                <span class="truncate text-sm font-medium text-(--wui-color-text)">
                  {{ feed.title || feed.feed_url }}
                </span>
                <ResourceTag
                  v-if="feed.tag_name"
                  :name="feed.tag_name"
                  :color="feed.tag_color"
                  locked
                  class="shrink-0"
                />
              </div>
              <div class="truncate text-xs text-(--wui-color-text-tertiary)" :title="feed.feed_url">
                {{ feed.feed_url }}
              </div>
              <div
                class="truncate text-xs"
                :class="
                  feed.status === RSSFeedStatus.RSSFeedStatusError
                    ? 'text-(--wui-color-danger)'
                    : 'text-(--wui-color-text-secondary)'
                "
                :title="feedStatusText(feed)"
              >
                <MonoDigits :text="feedStatusText(feed)" />
              </div>
            </div>

            <div class="flex shrink-0 items-center gap-1.5">
              <web-ui-button
                icon
                variant="ghost"
                size="28"
                :disabled="Boolean(syncingByFeedId[feed.id])"
                :aria-label="`立即刷新 ${feed.title || feed.feed_url}`"
                data-rss-refresh-btn
                @click.stop="handleRefreshFeed(feed)"
              >
                <web-ui-icon
                  :icon="lucideRefreshCw"
                  :size="14"
                  :class="syncingByFeedId[feed.id] ? 'animate-spin' : ''"
                />
              </web-ui-button>
              <web-ui-switch
                :checked="feed.enabled"
                :aria-label="`启用或暂停 ${feed.title || feed.feed_url}`"
                data-rss-enable-switch
                @click.stop
                @change="handleToggleEnabled(feed, $event)"
              />
            </div>
          </div>
        </div>
      </OverlayScrollbarsComponent>
    </div>

    <div class="mt-2.5 flex shrink-0 items-center">
      <web-ui-button-group aria-label="RSS 订阅操作">
        <web-ui-tooltip portal content="取消 RSS 订阅">
          <web-ui-button
            ref="removeButtonRef"
            icon
            variant="ghost"
            data-rss-remove-selected-btn
            :disabled="!selectedFeed || busy"
            aria-label="取消 RSS 订阅"
            @click="selectedFeed && (removingFeedId = selectedFeed.id)"
          >
            <web-ui-icon :icon="lucideMinus" />
          </web-ui-button>
        </web-ui-tooltip>
        <web-ui-tooltip portal content="添加 RSS 订阅">
          <web-ui-button
            icon
            variant="ghost"
            data-rss-open-add-btn
            :disabled="!rt.isAvailable || !rt.rss || busy"
            aria-label="添加 RSS 订阅"
            @click="addOpen = true"
          >
            <web-ui-icon :icon="lucidePlus" />
          </web-ui-button>
        </web-ui-tooltip>
      </web-ui-button-group>
    </div>

    <Teleport v-if="dialogTeleportTarget" :to="dialogTeleportTarget">
      <RssAddDialog :open="addOpen" :runtime="rt" :busy="busy" @close="addOpen = false" @submit="handleAddFeed" />
      <RssRemoveDialog
        :feed="removingFeed"
        :busy="busy"
        @close="removingFeedId = null"
        @confirm="handleConfirmRemove"
      />
    </Teleport>
    <template v-else>
      <RssAddDialog :open="addOpen" :runtime="rt" :busy="busy" @close="addOpen = false" @submit="handleAddFeed" />
      <RssRemoveDialog
        :feed="removingFeed"
        :busy="busy"
        @close="removingFeedId = null"
        @confirm="handleConfirmRemove"
      />
    </template>
  </div>
</template>
