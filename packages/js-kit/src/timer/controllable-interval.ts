/**
 * @file timer
 * @description 增强型定时器工具（ControllableInterval）
 * 特性：
 * 1.进度保留：暂停 (pause) 时记录剩余时间，恢复 (resume) 时补全当前周期，而非重新计时
 * 2.状态可控：支持随时 start、pause、resume、stop
 * 3.链路稳健：基于递归 setTimeout 实现，避免原生 setInterval 在回调耗时过长时的“堆积”效应
 * 4.环境兼容：适配浏览器与 Node.js (SSR)，自动处理 Timeout 类型差异
 * 5.手动补触发：tick(delay) 在 delay 后额外触发一次回调，不改变暂停状态机；
 *   start/resume 会清理挂起的手动触发，只保留一个调度 timer id
 * @example
 * const timer = defineControllableInterval(() => {
 *   console.log('tick')
 * }, 1000))
 * timer.start()
 * setTimeout(() => {
 *   timer.pause() // 运行 800ms 后暂停，剩余 200ms
 *   setTimeout(() => {
 *     timer.resume() // 200ms 后立即触发回调，随后回归 1000ms 周期
 *   }, 500)
 * }, 800)
 */

import { definePlugin } from '@/plugin-system'

interface Options {
  callback: () => void
  interval: number
}

export function defineControllableInterval(options: Options) {
  return definePlugin(() => {
    const { callback, interval } = options
    let timerId: ReturnType<typeof globalThis.setTimeout> | null = null
    let isPaused = false
    // 重复调度链是否仍然活着。`isPaused` 只表达暂停，stop() 会把它复位成 false，
    // 所以回调内部调 stop() 时单看 isPaused 会误判成「恢复中，继续续期」而让定时器复活。
    let isRunning = false
    let remainingTime: number | null = null
    let currentDelay = interval
    let lastStartTime = 0

    function schedule(delay: number) {
      // 单一调度 timer id：start/resume/手动 tick 共用它，设置前先清理旧 timer id，
      // 否则运行中或暂停中手动 tick 后再 resume 会留下旧 timeout 双触发。
      if (timerId !== null) globalThis.clearTimeout(timerId)
      currentDelay = delay
      lastStartTime = globalThis.Date.now()
      timerId = globalThis.setTimeout(() => {
        timerId = null
        callback()
        // callback() 内的 stop() 会先清掉 isRunning，这里再续期前必须回查它，
        // 否则 stop() 之后仍会重新 setTimeout。
        if (isRunning && !isPaused) schedule(interval)
      }, delay)
    }

    // 手动 tick 不受 stop 约束：调用它就是显式重新点亮调度链，
    // 所以链内自我续期走 schedule() 而不是 tick()。
    function tick(delay: number) {
      isRunning = true
      schedule(delay)
    }

    function start() {
      if (timerId !== null || isPaused) return

      tick(interval)
    }

    function pause() {
      if (isPaused || (timerId === null && !isRunning)) return

      isPaused = true
      if (timerId !== null) {
        globalThis.clearTimeout(timerId)
        timerId = null
        const diff = globalThis.Date.now() - lastStartTime
        remainingTime = Math.max(0, Math.min(currentDelay, currentDelay - diff))
      } else {
        // 回调同步执行期间调用 pause()，下一周期按完整 interval 恢复。
        remainingTime = interval
      }
    }

    function resume() {
      if (!isPaused) return

      isPaused = false
      const delay = remainingTime ?? interval
      remainingTime = null
      tick(delay)
    }

    function stop() {
      if (timerId !== null) globalThis.clearTimeout(timerId)

      timerId = null
      isPaused = false
      isRunning = false
      remainingTime = null
      currentDelay = interval
    }

    return {
      tick,
      start,
      pause,
      resume,
      stop
    }
  })
}
