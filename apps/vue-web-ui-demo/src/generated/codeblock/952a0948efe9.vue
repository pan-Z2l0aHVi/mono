<template>
  <div class="flex w-full flex-col gap-4">
    <div class="flex flex-col gap-1.5">
      <span class="text-xs text-(--wui-color-text-secondary)">Ghost icon + Ghost icon · AI prompt</span>
      <web-ui-textarea
        full
        clearable
        :rows="2"
        aria-label="AI prompt"
        :value="prompt"
        placeholder="Type a prompt, or polish with AI..."
        @input="prompt = $event.currentTarget.value"
      >
        <web-ui-button
          slot="prefix"
          icon
          variant="ghost"
          size="24px"
          class="-ml-1 -my-0.5"
          aria-label="Add attachment"
          @click="status = 'Attachment picker opened'"
        >
          <web-ui-icon :icon="lucidePlus" :size="14"></web-ui-icon>
        </web-ui-button>
        <web-ui-button
          slot="suffix"
          icon
          variant="ghost"
          size="24px"
          class="-mr-1 -my-0.5"
          aria-label="Polish with AI"
          @click="applyPolish"
        >
          <web-ui-icon :icon="lucideSparkles" :size="14"></web-ui-icon>
        </web-ui-button>
      </web-ui-textarea>
    </div>

    <div class="flex flex-col gap-1.5">
      <span class="text-xs text-(--wui-color-text-secondary)">Secondary icon + Secondary text · Quick note</span>
      <web-ui-textarea
        full
        :rows="2"
        aria-label="Quick note"
        :value="note"
        placeholder="Jot down a thought..."
        @input="note = $event.currentTarget.value"
      >
        <web-ui-button
          slot="prefix"
          icon
          variant="secondary"
          size="24px"
          class="-ml-1 -my-0.5"
          aria-label="Paste text"
          @click="pasteNote"
        >
          <web-ui-icon :icon="lucideClipboardPaste" :size="14"></web-ui-icon>
        </web-ui-button>
        <web-ui-button
          slot="suffix"
          variant="secondary"
          size="24px"
          class="-mr-1 -my-0.5"
          @click="status = `Note saved (${note.length} chars)`"
        >
          Save
        </web-ui-button>
      </web-ui-textarea>
    </div>

    <div class="flex flex-col gap-1.5">
      <span class="text-xs text-(--wui-color-text-secondary)">Ghost text + Ghost icon · Copy review</span>
      <web-ui-textarea
        full
        :rows="2"
        aria-label="Copy review"
        :value="draft"
        placeholder="Enter copy to review..."
        @input="draft = $event.currentTarget.value"
      >
        <web-ui-button
          slot="prefix"
          variant="ghost"
          size="24px"
          class="-ml-1 -my-0.5"
          @click="status = 'Switched to English review mode'"
        >
          EN
        </web-ui-button>
        <web-ui-button
          slot="suffix"
          icon
          variant="ghost"
          size="24px"
          class="-mr-1 -my-0.5"
          aria-label="Copy text"
          @click="status = `Copied ${draft.length} characters`"
        >
          <web-ui-icon :icon="lucideCopy" :size="14"></web-ui-icon>
        </web-ui-button>
      </web-ui-textarea>
    </div>

    <div class="flex flex-col gap-1.5">
      <span class="text-xs text-(--wui-color-text-secondary)">Secondary text + Secondary icon · Template send</span>
      <web-ui-textarea full :rows="2" aria-label="Template send" placeholder="Write a message or load a template...">
        <web-ui-button
          slot="prefix"
          variant="secondary"
          size="24px"
          class="-ml-1 -my-0.5"
          @click="status = 'Reply template loaded'"
        >
          Template
        </web-ui-button>
        <web-ui-button
          slot="suffix"
          icon
          variant="secondary"
          size="24px"
          class="-mr-1 -my-0.5"
          aria-label="Send"
          @click="status = 'Message sent'"
        >
          <web-ui-icon :icon="lucideArrowRight" :size="14"></web-ui-icon>
        </web-ui-button>
      </web-ui-textarea>
    </div>

    <output v-if="status" class="text-xs text-(--wui-color-text-secondary)">Last action: {{ status }}</output>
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
const note = ref('Meeting notes to organize')
const draft = ref('This copy works well for the launch hero section.')
const status = ref('')

function applyPolish() {
  prompt.value = 'Rewrite this paragraph to be tighter and clearer.'
  status.value = 'Polish instruction inserted'
}

function pasteNote() {
  note.value = note.value ? `${note.value} · pasted` : 'Pasted from clipboard'
  status.value = 'Clipboard snippet inserted'
}
</script>
