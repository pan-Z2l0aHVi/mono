<script setup lang="ts">
import appScrollbarsOptions from '@greypan/app-scrollbars'
import type { WebUiDialog, WebUiEvent, WebUiTextarea } from '@greypan/web-ui'
import { toast } from '@greypan/web-ui/components/toast'
import { lucideClipboardPaste, octiconTrash16 } from '@greypan/web-ui/icons'
import { useForm } from '@tanstack/vue-form'
import { OverlayScrollbarsComponent } from 'overlayscrollbars-vue'
import { Virtualizer } from 'virtua/vue'
import { computed, ref, watch } from 'vue'
import { z } from 'zod'

import { MonoDigits } from '@/components/mono-digits'
import { useOverlayScrollbarsViewport } from '@/composables/useOverlayScrollbarsViewport'
import { createLibraryRuntime } from '@/services/library'

import { extractImportLinks } from './linkImport'
import { normalizeLibraryURL } from './restore'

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

const linkFormSchema = z.object({
  draft: z.string().trim().min(1, '请输入有效的网络链接')
})

const form = useForm({
  defaultValues: {
    draft: ''
  },
  validators: {
    onSubmit: linkFormSchema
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
    if (!candidates.value.length) return
    emit(
      'submit',
      candidates.value.map(candidate => candidate.url)
    )
    emit('update:open', false)
  }
})

const draft = form.useSelector(state => state.values.draft)

watch(
  () => props.open,
  open => {
    if (!open) return
    form.reset({ draft: props.initialValue })
    clipboardHTML.value = ''
    clipboardBaseURL.value = ''
    dismissed.value = new Set()
  },
  { immediate: true }
)

const extraction = computed(() =>
  props.mode === 'add'
    ? extractImportLinks({
        text: draft.value,
        html: clipboardHTML.value,
        baseUrl: clipboardBaseURL.value
      })
    : null
)
const candidates = computed(() => (extraction.value?.candidates ?? []).filter(item => !dismissed.value.has(item.url)))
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
  props.mode === 'add' ? 'https://example.com/page 或其他包含链接的文字' : 'https://example.com/page'
)
const submitButtonLabel = computed(() =>
  props.mode === 'add' ? (candidates.value.length ? `添加 ${candidates.value.length} 条链接` : '添加链接') : '更新链接'
)
const recognizedSummary = computed(() =>
  candidates.value.length === 1 ? '识别到 1 条链接' : `识别到 ${candidates.value.length} 条链接`
)
const dedupedSummary = computed(() => (duplicates.value === 1 ? ' · 已去重 1 条' : ` · 已去重 ${duplicates.value} 条`))
const invalidSummary = computed(() => ` · ${invalid.value.length} 条无法识别`)

function handleInput(event: WebUiEvent<WebUiTextarea, 'input'>) {
  form.setFieldValue('draft', event.target.value)
  // 手动编辑后文本成为唯一事实来源，旧的剪贴板 HTML 与已删除项都作废。
  clipboardHTML.value = ''
  clipboardBaseURL.value = ''
  dismissed.value = new Set()
}
async function pasteClipboard() {
  try {
    const content = await runtime.system.readClipboardContent()
    if (!props.open) return
    form.setFieldValue('draft', content.text)
    clipboardHTML.value = content.html ?? ''
    clipboardBaseURL.value = content.base_url ?? ''
    dismissed.value = new Set()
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
      >
        <web-ui-tooltip slot="suffix" portal content="从剪切板导入">
          <web-ui-button
            class="-my-1 -mr-1.5 shrink-0"
            icon
            variant="ghost"
            size="28"
            aria-label="粘贴链接"
            @click.stop="pasteClipboard"
          >
            <web-ui-icon :icon="lucideClipboardPaste" />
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
          class="max-h-56 overflow-auto rounded-[14px] bg-[#f5f5f7] p-1 [--app-scrollbar-padding-axis:9px] dark:bg-[color-mix(in_srgb,var(--wui-color-text)_6%,transparent)]"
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
      {{ submitButtonLabel }}
    </web-ui-button>
    <web-ui-button slot="footer" variant="secondary" full @click="emit('update:open', false)">取消</web-ui-button>
  </web-ui-dialog>
</template>
