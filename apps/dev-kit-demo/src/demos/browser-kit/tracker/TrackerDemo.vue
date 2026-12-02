<script setup lang="ts">
import {
  defineBatchTrack,
  defineLastWords,
  defineOfflineRestore,
  definePageErrors,
  defineTracker
} from '@greypan/browser-kit'
import { computed, onBeforeUnmount, ref } from 'vue'

interface SentBatch {
  id: number
  at: string
  payload: object
}

const paused = ref(false)
const sentLog = ref<SentBatch[]>([])
const queuedCount = ref(0)
let seq = 0

const tracker = defineTracker({
  url: '/demo/intercepted-track',
  persistenceKey: 'dev-kit-demo-tracker',
  transport: async payload => {
    seq += 1
    sentLog.value = [
      {
        id: seq,
        at: new Date().toLocaleTimeString(),
        payload
      },
      ...sentLog.value.slice(0, 9)
    ]
    queuedCount.value = 0
  }
})
  .use(defineBatchTrack({ defaultBatchDelay: 600, maxBatchKB: 64 }))
  .use(defineOfflineRestore())
  .use(defineLastWords())
  .use(definePageErrors({ maxErrors: 10, dedupeWindowMs: 2000 }))
  .make()

function trackEvent(eventName: string) {
  queuedCount.value += 1
  tracker.track({ event: eventName, ts: Date.now() })
}

async function toggleOffline() {
  if (paused.value) {
    paused.value = false
    await tracker.resume()
  } else {
    paused.value = true
    tracker.pause()
  }
}

async function flushNow() {
  await tracker.flush()
}

const statusText = computed(() => (paused.value ? '已暂停（离线模拟）' : '运行中'))

function triggerSampleError() {
  // 主动触发一个受控的未处理 Promise 拒绝以演示 definePageErrors 捕获
  const message = '演示触发的未处理异常（已被内存 transport 拦截）'
  void Promise.reject(new Error(message))
}

function clearLogs() {
  sentLog.value = []
}

onBeforeUnmount(() => {
  tracker.stop()
})
</script>

<template>
  <div class="flex flex-col gap-3 text-sm">
    <div class="flex flex-wrap items-center gap-2">
      <web-ui-button variant="primary" size="32" @click="trackEvent('button_click')">上报点击事件</web-ui-button>
      <web-ui-button variant="secondary" size="32" @click="trackEvent('page_view')">上报浏览事件</web-ui-button>
      <web-ui-button variant="secondary" size="32" @click="flushNow">立即 Flush</web-ui-button>
      <web-ui-button variant="secondary" size="32" @click="toggleOffline">
        {{ paused ? '恢复在线（resume）' : '模拟离线（pause）' }}
      </web-ui-button>
      <web-ui-button variant="secondary" size="32" @click="triggerSampleError">触发示例异常</web-ui-button>
      <web-ui-button variant="ghost" size="32" @click="clearLogs">清空日志</web-ui-button>
    </div>

    <div class="flex flex-wrap gap-4 text-xs text-(--wui-color-text-secondary)">
      <span>当前状态：{{ statusText }}</span>
      <span>待冲刷计数：{{ queuedCount }}</span>
      <span>已拦截批次：{{ sentLog.length }}</span>
    </div>

    <div class="max-h-48 overflow-auto rounded-md bg-(--wui-color-page) p-2 font-mono text-xs">
      <div v-if="sentLog.length === 0" class="text-(--wui-color-text-secondary)">
        暂无上报记录。点击上方按钮触发批量聚合或立即 Flush（全部请求均由内存 transport 拦截，不会发出真实网络请求）。
      </div>
      <div v-for="entry in sentLog" :key="entry.id" class="border-b border-(--wui-color-border) py-1 last:border-b-0">
        <span class="text-(--wui-color-text-secondary)">#{{ entry.id }} [{{ entry.at }}]</span>
        {{ JSON.stringify(entry.payload) }}
      </div>
    </div>
  </div>
</template>
