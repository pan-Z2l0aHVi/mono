<template>
  <div class="flex w-full flex-col gap-4">
    <div class="flex flex-col gap-1.5">
      <span class="text-xs text-(--wui-color-text-secondary)">Ghost 图标 + Ghost 图标 · AI 对话输入</span>
      <web-ui-textarea
        full
        clearable
        :rows="2"
        aria-label="AI 对话输入"
        :value="prompt"
        placeholder="输入提示词，或点击右侧润色..."
        @input="prompt = $event.currentTarget.value"
      >
        <web-ui-button
          slot="prefix"
          icon
          variant="ghost"
          size="24px"
          class="-ml-1 -my-0.5"
          aria-label="添加附件"
          @click="status = '已打开附件选择器'"
        >
          <web-ui-icon :icon="lucidePlus" :size="14"></web-ui-icon>
        </web-ui-button>
        <web-ui-button
          slot="suffix"
          icon
          variant="ghost"
          size="24px"
          class="-mr-1 -my-0.5"
          aria-label="AI 润色"
          @click="applyPolish"
        >
          <web-ui-icon :icon="lucideSparkles" :size="14"></web-ui-icon>
        </web-ui-button>
      </web-ui-textarea>
    </div>

    <div class="flex flex-col gap-1.5">
      <span class="text-xs text-(--wui-color-text-secondary)">Secondary 图标 + Secondary 文字 · 快捷备注</span>
      <web-ui-textarea
        full
        :rows="2"
        aria-label="快捷备注"
        :value="note"
        placeholder="写下你的想法..."
        @input="note = $event.currentTarget.value"
      >
        <web-ui-button
          slot="prefix"
          icon
          variant="secondary"
          size="24px"
          class="-ml-1 -my-0.5"
          aria-label="粘贴内容"
          @click="pasteNote"
        >
          <web-ui-icon :icon="lucideClipboardPaste" :size="14"></web-ui-icon>
        </web-ui-button>
        <web-ui-button
          slot="suffix"
          variant="secondary"
          size="24px"
          class="-mr-1 -my-0.5"
          @click="status = `已保存备注（${note.length} 字）`"
        >
          保存
        </web-ui-button>
      </web-ui-textarea>
    </div>

    <div class="flex flex-col gap-1.5">
      <span class="text-xs text-(--wui-color-text-secondary)">Ghost 文字 + Ghost 图标 · 文案校对</span>
      <web-ui-textarea
        full
        :rows="2"
        aria-label="文案校对"
        :value="draft"
        placeholder="输入待校对文案..."
        @input="draft = $event.currentTarget.value"
      >
        <web-ui-button
          slot="prefix"
          variant="ghost"
          size="24px"
          class="-ml-1 -my-0.5"
          @click="status = '已切换为中文校对模式'"
        >
          中文
        </web-ui-button>
        <web-ui-button
          slot="suffix"
          icon
          variant="ghost"
          size="24px"
          class="-mr-1 -my-0.5"
          aria-label="复制文案"
          @click="status = `已复制 ${draft.length} 字文案`"
        >
          <web-ui-icon :icon="lucideCopy" :size="14"></web-ui-icon>
        </web-ui-button>
      </web-ui-textarea>
    </div>

    <div class="flex flex-col gap-1.5">
      <span class="text-xs text-(--wui-color-text-secondary)">Secondary 文字 + Secondary 图标 · 模板发送</span>
      <web-ui-textarea full :rows="2" aria-label="模板发送" placeholder="输入内容或从模板开始...">
        <web-ui-button
          slot="prefix"
          variant="secondary"
          size="24px"
          class="-ml-1 -my-0.5"
          @click="status = '已加载回复模板'"
        >
          模板
        </web-ui-button>
        <web-ui-button
          slot="suffix"
          icon
          variant="secondary"
          size="24px"
          class="-mr-1 -my-0.5"
          aria-label="发送"
          @click="status = '已发送消息'"
        >
          <web-ui-icon :icon="lucideArrowRight" :size="14"></web-ui-icon>
        </web-ui-button>
      </web-ui-textarea>
    </div>

    <output v-if="status" class="text-xs text-(--wui-color-text-secondary)">最近操作：{{ status }}</output>
  </div>
</template>

<script setup lang="ts">
import {
  lucideArrowRight,
  lucideClipboardPaste,
  lucideCopy,
  lucidePlus,
  lucideSparkles
} from '@greypan/web-ui/icons'
import { ref } from 'vue'

const prompt = ref('')
const note = ref('待整理会议纪要')
const draft = ref('这段文案适合放在产品发布页首屏。')
const status = ref('')

function applyPolish() {
  prompt.value = '请帮我把这段话改写得更简洁、有力量。'
  status.value = '已填入润色指令'
}

function pasteNote() {
  note.value = note.value ? `${note.value} · 已粘贴` : '来自剪贴板的备注'
  status.value = '已插入粘贴内容'
}
</script>
