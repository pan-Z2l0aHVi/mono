<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import { lucideClipboardPaste } from '@greypan/icons/lucide'
import { octiconTrash16 } from '@greypan/icons/octicon'
import type { WebUiDialog, WebUiEvent, WebUiTextarea } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { useForm } from '@tanstack/vue-form'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { Virtualizer } from 'virtua/vue'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { z } from 'zod'

import { MonoDigits } from '@/components/mono-digits'
import { useOverlayScrollbarsViewport } from '@/composables/use-overlay-scrollbars-viewport'
import { createLibraryRuntime } from '@/services/library'
import { extractImportLinks } from '@/utils/library/link-import'
import { normalizeLibraryURL } from '@/utils/library/restore'

const props = defineProps<{ open: boolean; initialValue: string; mode: 'add' | 'restore' }>()
/** submit 一律传数组：add 模式是多链接，restore 模式固定一条。 */
const emit = defineEmits<{ 'update:open': [value: boolean]; submit: [urls: string[]] }>()
const runtime = createLibraryRuntime()
// 剪贴板 HTML 与来源地址独立保存：它们只在「粘贴」时提供，用户一旦手动编辑文本就作废。
const clipboardHTML = ref('')
const clipboardBaseURL = ref('')
const dismissed = ref(new Set<string>())
const {
  viewport: previewScroll,
  onInitialized: handlePreviewScrollbarsInitialized,
  onDestroyed: handlePreviewScrollbarsDestroyed
} = useOverlayScrollbarsViewport()

// 连续输入统一走短防抖，避免每次按键同步跑正则与 URL 解析；
// 粘贴按钮与提交前立即同步，保证不提交过期候选。
const PARSE_DEBOUNCE_MS = 80

const resourceLinkSchema = z.object({
  draft: z.string()
})

const form = useForm({
  defaultValues: {
    draft: ''
  },
  validators: {
    onSubmit: resourceLinkSchema
  },
  onSubmit: ({ value }) => {
    if (props.mode === 'restore') {
      const url = normalizeLibraryURL(value.draft)
      if (!url) {
        toast.error('请输入有效的网络链接', { position: 'top-center' })
        return
      }
      emit('submit', [url])
      emit('update:open', false)
      return
    }
    syncParsedDraftNow(value.draft)
    if (!candidates.value.length) return
    emit(
      'submit',
      candidates.value.map(candidate => candidate.url)
    )
    emit('update:open', false)
  }
})

const draft = form.useSelector(state => state.values.draft)
const parsedDraft = ref('')
let parseTimer: ReturnType<typeof setTimeout> | null = null

function clearParseTimer() {
  if (parseTimer === null) return
  clearTimeout(parseTimer)
  parseTimer = null
}

function syncParsedDraftNow(next: string) {
  clearParseTimer()
  parsedDraft.value = next
}

function scheduleParsedDraft() {
  clearParseTimer()
  parseTimer = setTimeout(() => {
    parseTimer = null
    parsedDraft.value = draft.value
  }, PARSE_DEBOUNCE_MS)
}

function resetClipboardState() {
  if (clipboardHTML.value) clipboardHTML.value = ''
  if (clipboardBaseURL.value) clipboardBaseURL.value = ''
  if (dismissed.value.size) dismissed.value = new Set()
}

onScopeDispose(clearParseTimer)

watch(
  () => props.open,
  open => {
    clearParseTimer()
    if (!open) return
    form.reset({ draft: props.initialValue })
    parsedDraft.value = props.initialValue
    resetClipboardState()
  },
  { immediate: true }
)

const extraction = computed(() =>
  props.mode === 'add'
    ? extractImportLinks({
        text: parsedDraft.value,
        html: clipboardHTML.value,
        baseUrl: clipboardBaseURL.value
      })
    : null
)
const candidates = computed((previous?: ReturnType<typeof extractImportLinks>['candidates']) => {
  const next = (extraction.value?.candidates ?? []).filter(item => !dismissed.value.has(item.url))
  // 连续输入普通文字或空白且提取出的 URL 集合未变时复用旧引用，避免 Virtualizer 无谓重排。
  if (previous && previous.length === next.length && previous.every((item, idx) => item.url === next[idx]?.url)) {
    return previous
  }
  return next
})
const duplicates = computed(() => extraction.value?.duplicates ?? 0)
const invalid = computed(() => extraction.value?.invalid ?? [])
const submitDisabled = computed(() => (props.mode === 'add' ? candidates.value.length === 0 : !draft.value.trim()))

function handleOpenChange(event: WebUiEvent<WebUiDialog, 'open-change'>) {
  if (event.target === event.currentTarget && !event.detail.open) emit('update:open', false)
}

const dialogTitle = computed(() => (props.mode === 'add' ? '导入链接' : '新资源链接'))
const dialogDescription = computed(() =>
  props.mode === 'add' ? '粘贴一段文字即可提取其中的全部链接，每行一条也可以' : '输入或粘贴新的网络链接以替换失效来源'
)
const linkInputPlaceholder = computed(() =>
  props.mode === 'add' ? '粘贴链接或包含链接的文本…' : 'https://example.com'
)
const submitButtonLabel = computed(() => {
  if (props.mode !== 'add') return '更新链接'
  if (candidates.value.length === 0) return '添加链接'
  return candidates.value.length === 1 ? '添加 1 条链接' : `添加 ${candidates.value.length} 条链接`
})
const recognizedSummary = computed(() =>
  candidates.value.length === 1 ? '识别到 1 条链接' : `识别到 ${candidates.value.length} 条链接`
)
const dedupedSummary = computed(() => (duplicates.value === 1 ? ' · 已去重 1 条' : ` · 已去重 ${duplicates.value} 条`))
const invalidSummary = computed(() => ` · ${invalid.value.length} 条无法识别`)

function handleInput(event: Event) {
  const target = (event.currentTarget ?? event.target) as WebUiTextarea | null
  if (!target) return
  const next = target.value
  if (next === draft.value) return
  form.setFieldValue('draft', next)
  // 手动编辑后文本成为唯一事实来源，旧的剪贴板 HTML 与已删除项都作废。
  resetClipboardState()
  if (props.mode === 'add') scheduleParsedDraft()
}
function handleKeydown(event: KeyboardEvent) {
  // 仅响应输入框自身的 Enter（shadow 内 <textarea> 会 retarget 到宿主 currentTarget），
  // 避免 slot="suffix" 粘贴按钮上按 Enter 冒泡后误触发提交。
  if (event.isComposing || event.key !== 'Enter' || event.target !== event.currentTarget) return
  if (props.mode === 'restore') {
    event.preventDefault()
    submit()
    return
  }
  // add 模式允许直接按 Enter 换行逐条输入，仅 Cmd/Ctrl+Enter 提交。
  if (!event.metaKey && !event.ctrlKey) return
  event.preventDefault()
  submit()
}
async function pasteClipboard() {
  try {
    const content = await runtime.system.readClipboardContent()
    if (!props.open) return
    form.setFieldValue('draft', content.text)
    clipboardHTML.value = content.html ?? ''
    clipboardBaseURL.value = content.base_url ?? ''
    if (dismissed.value.size) dismissed.value = new Set()
    syncParsedDraftNow(content.text)
  } catch {
    toast.error('无法读取剪贴板', { position: 'top-center', message: '请手动粘贴链接' })
  }
}
function removeCandidate(url: string) {
  dismissed.value = new Set([...dismissed.value, url])
}
function submit() {
  void form.handleSubmit()
}
</script>

<template>
  <web-ui-dialog :open="open" controlled no-backdrop-close @open-change="handleOpenChange">
    <span slot="header">{{ dialogTitle }}</span>

    <div class="grid gap-2">
      <p class="m-0 text-xs leading-4 text-(--wui-color-text-secondary)">
        {{ dialogDescription }}
      </p>
      <web-ui-textarea
        :value="draft"
        full
        autosize
        :rows="1"
        :max-height="105"
        aria-label="新链接"
        :placeholder="linkInputPlaceholder"
        @input="handleInput"
        @change="handleInput"
        @keydown="handleKeydown"
      >
        <web-ui-tooltip slot="suffix" portal content="从剪切板导入">
          <web-ui-button
            class="-my-[3.5px] -mr-2 shrink-0 [--wui-button-width:40px]"
            icon
            variant="secondary"
            size="28"
            aria-label="粘贴链接"
            @click.stop="pasteClipboard"
          >
            <web-ui-icon :icon="lucideClipboardPaste" :size="16" />
          </web-ui-button>
        </web-ui-tooltip>
      </web-ui-textarea>
      <div v-if="mode === 'add' && (candidates.length || invalid.length)" class="grid min-w-0 gap-1.5">
        <p class="m-0 text-xs leading-4 text-(--wui-color-text-secondary)">
          <MonoDigits :text="recognizedSummary" /><span v-if="duplicates"><MonoDigits :text="dedupedSummary" /></span
          ><span v-if="invalid.length" class="text-(--wui-color-danger)"><MonoDigits :text="invalidSummary" /></span>
        </p>
        <OverlayScrollbarsComponent
          v-if="candidates.length"
          :options="appScrollbarsOptions"
          class="max-h-56 overflow-auto rounded-[14px] bg-(--wui-color-surface-raised) p-1 [--app-scrollbar-padding-axis:9px]"
          data-link-preview
          @os-initialized="handlePreviewScrollbarsInitialized"
          @os-destroyed="handlePreviewScrollbarsDestroyed"
        >
          <!-- 上千条也不另建列表：virtua 只渲染可视行，少量条目时开销可忽略。 -->
          <Virtualizer
            :key="previewScroll ? 'os-viewport' : 'fallback'"
            :data="candidates"
            :item-size="32"
            :scroll-ref="previewScroll"
            as="ol"
            item="li"
            class="m-0 list-none p-0"
          >
            <template #default="{ item }">
              <div
                class="flex min-w-0 items-center gap-1 rounded-[10px] px-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
              >
                <span
                  class="min-w-0 flex-1 truncate font-mono text-xs leading-8 text-(--wui-color-text)"
                  :title="item.url"
                >
                  {{ item.url }}
                </span>
                <web-ui-button
                  icon
                  variant="ghost"
                  size="24"
                  class="[--wui-button-color:var(--wui-color-danger)]"
                  :aria-label="`移除 ${item.url}`"
                  @click="removeCandidate(item.url)"
                >
                  <web-ui-icon :icon="octiconTrash16" />
                </web-ui-button>
              </div>
            </template>
          </Virtualizer>
        </OverlayScrollbarsComponent>
        <ul v-if="invalid.length" class="m-0 grid min-w-0 list-none gap-0.5 p-0">
          <li
            v-for="raw in invalid.slice(0, 3)"
            :key="raw"
            class="min-w-0 truncate font-mono text-xs text-(--wui-color-danger)"
            :title="raw"
          >
            无法识别：{{ raw }}
          </li>
        </ul>
      </div>
    </div>

    <web-ui-button slot="footer" variant="primary" full :disabled="submitDisabled" @click="submit">
      <MonoDigits :text="submitButtonLabel" />
    </web-ui-button>
    <web-ui-button slot="footer" variant="secondary" full @click="emit('update:open', false)">取消</web-ui-button>
  </web-ui-dialog>
</template>
