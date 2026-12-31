<script setup lang="ts">
import { lucideCircleAlert } from '@greypan/icons/lucide'
import type { WebUiDialog, WebUiEvent, WebUiInput, WebUiInputNumber, WebUiSelect } from '@greypan/web-ui'
import { useForm } from '@tanstack/vue-form'
import { computed, ref, watch } from 'vue'
import { z } from 'zod'

import HelpTooltip from '@/components/help-tooltip/index.vue'
import { MonoDigits } from '@/components/mono-digits'
import { webUiClearLabel } from '@/i18n'
import type { AddRSSFeedInputDTO, LibraryRuntime, RSSFeedPreviewDTO } from '@/services/library'
import { userMessage } from '@/services/library/user-message'

const props = defineProps<{
  open: boolean
  runtime: LibraryRuntime
  busy: boolean
}>()

const emit = defineEmits<{
  close: []
  submit: [input: AddRSSFeedInputDTO]
}>()

const pollIntervalOptions = computed(() => [
  { value: '900', label: '每 15 分钟' },
  { value: '1800', label: '每 30 分钟' },
  { value: '3600', label: '每 1 小时' },
  { value: '21600', label: '每 6 小时' },
  { value: '86400', label: '每 24 小时' }
])

const rssAddSchema = z.object({
  feedUrl: z.string().trim().min(1, '请输入订阅地址'),
  tagName: z.string(),
  initialLimit: z.number().int().min(1).max(200),
  pollIntervalSec: z.string().refine(val => Number.isFinite(Number(val)) && Number(val) >= 60)
})

const form = useForm({
  defaultValues: {
    feedUrl: '',
    tagName: '',
    initialLimit: 50,
    pollIntervalSec: '1800'
  },
  validators: {
    onSubmit: rssAddSchema
  },
  onSubmit: ({ value }) => {
    const trimmedUrl = value.feedUrl.trim()
    if (!trimmedUrl || props.busy) return
    const sec = Number(value.pollIntervalSec)
    emit('submit', {
      feed_url: preview.value?.feed_url || trimmedUrl,
      tag_name: value.tagName.trim() || undefined,
      poll_interval_sec: Number.isFinite(sec) && sec >= 60 ? sec : 1800,
      initial_limit: Math.min(200, Math.max(1, Math.round(value.initialLimit || 50)))
    })
  }
})

const feedUrl = form.useSelector(state => state.values.feedUrl)
const tagName = form.useSelector(state => state.values.tagName)
const initialLimit = form.useSelector(state => state.values.initialLimit)
const pollIntervalSec = form.useSelector(state => state.values.pollIntervalSec)
const previewing = ref(false)
const preview = ref<RSSFeedPreviewDTO | null>(null)
const previewError = ref('')

const previewSummaryText = computed(() => {
  const current = preview.value
  return current ? `当前包含 ${current.item_count} 条内容` : ''
})

watch(
  () => props.open,
  open => {
    if (open) {
      form.reset({
        feedUrl: '',
        tagName: '',
        initialLimit: 50,
        pollIntervalSec: '1800'
      })
      previewing.value = false
      preview.value = null
      previewError.value = ''
    }
  },
  { flush: 'sync' }
)

const canPreview = computed(() => Boolean(feedUrl.value.trim()) && !previewing.value && !props.busy)
const canSubmit = computed(() => Boolean(feedUrl.value.trim()) && !previewing.value && !props.busy)

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target !== event.currentTarget) return
  if (!event.detail.open && !props.busy) emit('close')
}

function handleFeedUrlInput(event: Event) {
  const next = (event.currentTarget as WebUiInput).value ?? ''
  if (next !== feedUrl.value) {
    form.setFieldValue('feedUrl', next)
    preview.value = null
    previewError.value = ''
  }
}

function handleTagNameInput(event: Event) {
  form.setFieldValue('tagName', (event.currentTarget as WebUiInput).value ?? '')
}

function handleInitialLimitChange(event: Event) {
  const raw = Number((event.currentTarget as WebUiInputNumber).value)
  if (Number.isFinite(raw)) {
    form.setFieldValue('initialLimit', Math.min(200, Math.max(1, Math.round(raw))))
  }
}

function handlePollIntervalChange(event: WebUiEvent<WebUiSelect, 'change'>) {
  const val = String(event.target.value ?? '')
  if (val) form.setFieldValue('pollIntervalSec', val)
}

async function runPreview() {
  const trimmed = feedUrl.value.trim()
  if (!trimmed || !props.runtime.rss || previewing.value) return
  previewing.value = true
  previewError.value = ''
  try {
    const result = await props.runtime.rss.previewFeed(trimmed)
    preview.value = result
    if (!tagName.value.trim() && result.suggested_tag_name) {
      form.setFieldValue('tagName', result.suggested_tag_name)
    }
  } catch (err) {
    preview.value = null
    previewError.value = userMessage(err, '解析订阅源失败，请检查地址是否可访问')
  } finally {
    previewing.value = false
  }
}

function handleSubmit() {
  if (!feedUrl.value.trim() || props.busy) return
  void form.handleSubmit()
}
</script>

<template>
  <web-ui-dialog
    :open="open"
    controlled
    no-backdrop-close
    .noEscapeClose="busy"
    .ariaDialogLabel="'添加 RSS 订阅'"
    data-rss-add-dialog
    class="[--wui-dialog-width:min(90vw,480px)] [--wui-dialog-padding-top:20px] [--wui-dialog-padding-bottom:20px] [--wui-dialog-desc-focus-padding:6px] [--wui-dialog-desc-gap:16px] [--wui-dialog-title-gap:8px] [--wui-dialog-max-height:max(0px,calc(min(90vh,520px)_-_116px_-_var(--wui-control-size,36px)))]"
    @open-change="handleOpenChange"
  >
    <span slot="header">添加 RSS 订阅</span>

    <div
      class="-mx-1.5 flex h-(--wui-dialog-max-height) min-h-0 flex-col gap-3.5 overflow-y-auto px-1.5 pt-1.5 pb-1 text-sm"
    >
      <div class="flex flex-col gap-1.5">
        <div class="flex min-h-6 items-center">
          <HelpTooltip content="支持 RSS / Atom / JSON Feed" label="订阅地址说明">
            <span class="text-xs font-medium text-(--wui-color-text-secondary)">订阅地址</span>
          </HelpTooltip>
        </div>
        <web-ui-input
          :value="feedUrl"
          clearable
          .ariaLabels="{ clear: webUiClearLabel() }"
          :disabled="busy || previewing"
          placeholder="https://example.com/feed.xml"
          aria-label="RSS 订阅地址"
          class="w-full [--wui-input-width:100%]"
          @input="handleFeedUrlInput"
          @keydown.enter.prevent="runPreview"
        >
          <web-ui-button
            slot="suffix"
            variant="secondary"
            size="28"
            class="-my-[3.5px] -mr-2 shrink-0"
            :disabled="!canPreview"
            data-rss-preview-btn
            @click.stop="runPreview"
          >
            {{ previewing ? '解析中…' : '解析' }}
          </web-ui-button>
        </web-ui-input>
        <p v-if="previewError" class="m-0 flex items-center gap-1.5 text-xs text-(--wui-color-danger)">
          <web-ui-icon :icon="lucideCircleAlert" :size="13" class="shrink-0" aria-hidden="true" />
          <span class="min-w-0 wrap-anywhere">{{ previewError }}</span>
        </p>
      </div>

      <div
        v-if="preview"
        data-rss-preview-summary
        class="rounded-[14px] bg-(--wui-color-surface-secondary) px-3.5 py-2.5 text-xs text-(--wui-color-text-secondary)"
      >
        <div class="truncate font-medium text-(--wui-color-text)">{{ preview.title || preview.feed_url }}</div>
        <div class="mt-0.5"><MonoDigits :text="previewSummaryText" /></div>
      </div>

      <div class="flex flex-col gap-1.5">
        <span class="text-xs font-medium text-(--wui-color-text-secondary)">受保护标签，留空自动生成</span>
        <web-ui-input
          :value="tagName"
          clearable
          .ariaLabels="{ clear: webUiClearLabel() }"
          :disabled="busy"
          placeholder="例如：科技新闻"
          aria-label="订阅标签名称"
          class="w-full [--wui-input-width:100%]"
          @input="handleTagNameInput"
        />
        <p
          v-if="preview?.tag_conflict && tagName.trim().toLowerCase() === preview.suggested_tag_name.toLowerCase()"
          class="m-0 text-xs text-(--wui-color-danger)"
        >
          该标签已被其他 RSS 订阅占用，请修改为其他名称。
        </p>
        <p
          v-else-if="preview?.existing_tag && tagName.trim().toLowerCase() === preview.suggested_tag_name.toLowerCase()"
          class="m-0 text-xs text-(--wui-color-text-secondary)"
        >
          库中已存在同名标签，订阅后该标签将转为受保护状态（不可删除或改名）。
        </p>
      </div>

      <div data-rss-add-options class="rounded-[18px] bg-(--wui-color-surface)">
        <div
          data-rss-add-option
          class="relative box-border flex min-h-11 items-center justify-between gap-4 px-4 py-1.5"
        >
          <span class="text-sm text-(--wui-color-text)">首次入库上限</span>
          <web-ui-input-number
            variant="ghost"
            :value="initialLimit"
            :min="1"
            :max="200"
            :step="10"
            :disabled="busy"
            aria-label="首次入库上限"
            @input="handleInitialLimitChange"
            @change="handleInitialLimitChange"
          />
        </div>
        <div
          data-rss-add-option
          class="relative box-border flex min-h-11 items-center justify-between gap-4 px-4 py-1.5 before:absolute before:inset-x-4 before:top-0 before:h-px before:bg-(--interweave-divider) before:content-['']"
        >
          <span class="text-sm text-(--wui-color-text)">轮询间隔</span>
          <web-ui-select
            variant="ghost"
            align="right"
            placement="bottom-end"
            :value="pollIntervalSec"
            portal
            :disabled="busy"
            aria-label="轮询间隔"
            class="[--wui-input-width:auto]"
            @change="handlePollIntervalChange"
          >
            <web-ui-option v-for="opt in pollIntervalOptions" :key="opt.value" :value="opt.value" :label="opt.label">
              {{ opt.label }}
            </web-ui-option>
          </web-ui-select>
        </div>
      </div>
    </div>

    <div slot="footer" class="flex gap-3">
      <web-ui-button full variant="secondary" :disabled="busy" @click="emit('close')">取消</web-ui-button>
      <web-ui-button full variant="primary" :disabled="!canSubmit" data-rss-confirm-add-btn @click="handleSubmit">
        {{ busy ? '添加中…' : '添加订阅' }}
      </web-ui-button>
    </div>
  </web-ui-dialog>
</template>
