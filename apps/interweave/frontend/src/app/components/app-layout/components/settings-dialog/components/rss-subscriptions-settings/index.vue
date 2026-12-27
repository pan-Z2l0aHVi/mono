<script setup lang="ts">
import { lucidePlus, lucideRefreshCw, lucideRss, lucideTrash2 } from '@greypan/icons/lucide'
import type { WebUiSwitch } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { computed, onMounted, onScopeDispose, ref } from 'vue'

import RssAddDialog from '@/app/components/app-layout/components/settings-dialog/components/rss-subscriptions-settings/components/rss-add-dialog/index.vue'
import RssRemoveDialog from '@/app/components/app-layout/components/settings-dialog/components/rss-subscriptions-settings/components/rss-remove-dialog/index.vue'
import ResourceTag from '@/components/resource-tag/index.vue'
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

const removingFeed = computed(() => feeds.value.find(feed => feed.id === removingFeedId.value) ?? null)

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
  <div ref="rootRef" data-rss-subscriptions-settings class="flex flex-col gap-3">
    <div class="flex items-center justify-between gap-3 px-1">
      <p class="m-0 text-xs text-(--wui-color-text-secondary)">
        定时拉取 RSS / Atom / JSON Feed 中的文章与媒体，自动打上受保护标签并入库。
      </p>
      <web-ui-button
        size="32"
        variant="primary"
        data-rss-open-add-btn
        :disabled="!rt.isAvailable || !rt.rss"
        class="shrink-0"
        @click="addOpen = true"
      >
        <web-ui-icon slot="prefix" :icon="lucidePlus" :size="15" />
        <span>添加订阅</span>
      </web-ui-button>
    </div>

    <div
      v-if="loading && feeds.length === 0"
      class="rounded-[18px] bg-(--wui-color-surface) px-4 py-8 text-center text-sm text-(--wui-color-text-secondary)"
    >
      正在加载订阅列表…
    </div>

    <div
      v-else-if="feeds.length === 0"
      data-rss-empty-state
      class="flex flex-col items-center gap-2 rounded-[18px] bg-(--wui-color-surface) px-5 py-8 text-center"
    >
      <div
        class="flex size-10 items-center justify-center rounded-full bg-(--wui-color-surface-secondary) text-(--wui-color-text-secondary)"
      >
        <web-ui-icon :icon="lucideRss" :size="18" aria-hidden="true" />
      </div>
      <div class="text-sm font-medium text-(--wui-color-text)">尚未添加 RSS 订阅</div>
      <p class="m-0 max-w-xs text-xs text-(--wui-color-text-secondary)">
        支持标准 RSS、Atom 与 JSON Feed；订阅内容会自动识别图片、视频、音频与网页类型。
      </p>
    </div>

    <div v-else data-rss-feed-list class="overflow-hidden rounded-[18px] bg-(--wui-color-surface)">
      <div
        v-for="feed in feeds"
        :key="feed.id"
        data-rss-feed-row
        class="relative box-border flex items-center justify-between gap-3 px-4 py-3 not-first:before:absolute not-first:before:inset-x-4 not-first:before:top-0 not-first:before:h-px not-first:before:bg-(--interweave-divider) not-first:before:content-['']"
      >
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <div class="flex min-w-0 items-center gap-2">
            <span class="truncate text-sm font-medium text-(--wui-color-text)">
              {{ feed.title || feed.feed_url }}
            </span>
            <ResourceTag v-if="feed.tag_name" :name="feed.tag_name" :color="feed.tag_color" locked class="shrink-0" />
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
            {{ feedStatusText(feed) }}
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
            @click="handleRefreshFeed(feed)"
          >
            <web-ui-icon :icon="lucideRefreshCw" :size="14" :class="syncingByFeedId[feed.id] ? 'animate-spin' : ''" />
          </web-ui-button>
          <web-ui-button
            icon
            variant="ghost"
            size="28"
            :aria-label="`取消订阅 ${feed.title || feed.feed_url}`"
            data-rss-remove-btn
            @click="removingFeedId = feed.id"
          >
            <web-ui-icon :icon="lucideTrash2" :size="14" />
          </web-ui-button>
          <web-ui-switch
            :checked="feed.enabled"
            :aria-label="`启用或暂停 ${feed.title || feed.feed_url}`"
            data-rss-enable-switch
            @change="handleToggleEnabled(feed, $event)"
          />
        </div>
      </div>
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
