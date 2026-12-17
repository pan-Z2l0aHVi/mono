<template>
  <div class="flex w-full max-w-md flex-col gap-3">
    <web-ui-checkbox :checked="exclusive" @change="exclusive = $event.target.checked">同时只留一条</web-ui-checkbox>

    <web-ui-collapse
      v-for="item in sections"
      :key="item.title"
      :open="open.includes(item.title)"
      @open-change="setAt(item.title, $event.detail.open)"
    >
      <button
        type="button"
        class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-(--wui-color-border) bg-(--wui-color-surface-raised) px-4 py-3 text-left text-sm font-medium text-(--wui-color-text) transition-colors enabled:hover:bg-(--wui-color-surface-control) disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span>{{ item.title }}</span>
        <web-ui-icon
          :icon="lucideChevronDown"
          :size="16"
          class="shrink-0 text-(--wui-color-text-secondary) transition-transform duration-200 group-aria-expanded:rotate-180"
        ></web-ui-icon>
      </button>
      <div slot="content">
        <div class="p-3 text-sm">{{ item.body }}</div>
      </div>
    </web-ui-collapse>

    <output class="text-sm text-(--wui-color-text-secondary)">展开中：{{ open.join('、') || '一条都没有' }}</output>
  </div>
</template>

<script setup lang="ts">
import { lucideChevronDown } from '@greypan/web-ui/icons'
import { ref } from 'vue'

const sections = [
  { title: '发货', body: '工作日 18:00 前下单当天发出。' },
  { title: '退换', body: '签收后 7 天内可申请退换。' },
  { title: '发票', body: '下单时勾选发票，电子票 3 个工作日内开出。' }
]

const open = ref(['发货'])
const exclusive = ref(true)

function setAt(title: string, value: boolean) {
  if (!value) {
    open.value = open.value.filter(item => item !== title)
    return
  }
  open.value = exclusive.value ? [title] : [...open.value, title]
}
</script>
