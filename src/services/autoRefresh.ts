import { onBeforeUnmount, onMounted } from 'vue'
import { datasourceConfig } from '@/data/config'
import type { TextFetchResult } from '@/data/http'
import { refreshBus, type RefreshDomain } from './refreshBus'

export type AutoRefreshStatus = 'on' | 'off' | 'paused' | 'unavailable'

export interface AutoRefreshOptions {
  probe: (signal?: AbortSignal) => Promise<string | null | TextFetchResult>
  onChange: () => void | Promise<void>
  intervalMs: number
  enabled?: boolean
  onStatus?: (status: AutoRefreshStatus) => void
  onProbe?: () => void
}

function fingerprint(text: string): string {
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `${text.length}:${(hash >>> 0).toString(16)}`
}

/** 单域轮询调度器；只在可见时探测，内容变化才重拉当前视图。 */
export class AutoRefreshScheduler {
  private readonly options: AutoRefreshOptions
  private timer: ReturnType<typeof setInterval> | null = null
  private fingerprint: string | null = null
  private epoch = 0
  private probeSequence = 0
  private probing = false
  private controller: AbortController | null = null
  private unavailable = false
  private listening = false
  private status: AutoRefreshStatus = 'off'

  constructor(options: AutoRefreshOptions) {
    this.options = options
  }

  private visibility(): DocumentVisibilityState {
    return typeof document === 'undefined' ? 'visible' : document.visibilityState
  }

  private setStatus(status: AutoRefreshStatus) {
    this.status = status
    this.options.onStatus?.(status)
  }

  private clearTimer() {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private handleVisibility = () => {
    if (this.unavailable || this.status === 'off') return
    if (this.visibility() === 'hidden') {
      this.clearTimer()
      this.probeSequence += 1
      this.probing = false
      this.controller?.abort()
      this.controller = null
      this.setStatus('paused')
      return
    }
    this.startTimer()
    this.setStatus('on')
    void this.probe()
  }

  private startTimer() {
    this.clearTimer()
    this.timer = setInterval(() => void this.probe(), this.options.intervalMs)
  }

  start() {
    if ((this.options.enabled ?? true) === false || this.options.intervalMs <= 0) {
      this.setStatus('off')
      return
    }
    this.epoch += 1
    this.unavailable = false
    if (typeof document !== 'undefined' && !this.listening) {
      document.addEventListener('visibilitychange', this.handleVisibility)
      this.listening = true
    }
    if (this.visibility() === 'hidden') {
      this.setStatus('paused')
      return
    }
    this.setStatus('on')
    this.startTimer()
    void this.probe()
  }

  stop() {
    this.epoch += 1
    this.probeSequence += 1
    this.probing = false
    this.controller?.abort()
    this.controller = null
    this.clearTimer()
    if (typeof document !== 'undefined' && this.listening) {
      document.removeEventListener('visibilitychange', this.handleVisibility)
      this.listening = false
    }
    this.setStatus('off')
  }

  /**
   * 日期切换/页面加载后重置基线：丢弃旧指纹与在途探针，并立即探测一次建立当前内容基线。
   * 立即探测不触发 onChange，避免多余重载；之后的定时探针即可捕获新出现的文件。
   */
  resetBaseline() {
    this.fingerprint = null
    this.probeSequence += 1
    this.probing = false
    this.controller?.abort()
    this.controller = null
    if (this.status === 'on' && this.visibility() === 'visible') {
      void this.probe()
    }
  }

  async probe(): Promise<void> {
    if (this.visibility() === 'hidden' || this.unavailable || this.probing) return
    const epoch = this.epoch
    const sequence = ++this.probeSequence
    this.probing = true
    this.controller = new AbortController()
    try {
      const result = await this.options.probe(this.controller.signal)
      if (epoch !== this.epoch || sequence !== this.probeSequence) return
      if (typeof result === 'object' && result !== null && result.status === 'error') return
      const text = typeof result === 'object' && result !== null ? result.text : result
      this.options.onProbe?.()
      if (text === null || text.trim() === '') {
        this.unavailable = true
        this.clearTimer()
        this.setStatus('unavailable')
        return
      }
      const nextFingerprint = fingerprint(text)
      if (this.fingerprint !== null && nextFingerprint !== this.fingerprint) {
        await this.options.onChange()
        if (epoch !== this.epoch || sequence !== this.probeSequence) return
      }
      this.fingerprint = nextFingerprint
    } catch {
      // 轮询失败静默跳过，保留现有视图，下一轮继续。
    } finally {
      if (sequence === this.probeSequence) {
        this.probing = false
        this.controller = null
      }
    }
  }
}

export interface AutoRefreshController {
  resetBaseline(): void
}

export function useAutoRefresh(
  domain: RefreshDomain,
  probe: (signal?: AbortSignal) => Promise<string | null | TextFetchResult>,
  onChange: () => void | Promise<void>,
  enabled = true,
): AutoRefreshController {
  let scheduler: AutoRefreshScheduler | null = null

  onMounted(() => {
    scheduler = new AutoRefreshScheduler({
      probe,
      onChange,
      intervalMs: datasourceConfig.refresh.intervalMs,
      enabled: enabled && datasourceConfig.refresh.enabled,
      onStatus: (status) => { refreshBus.autoStatus[domain] = status },
      onProbe: () => { refreshBus.lastProbeAt[domain] = new Date().toISOString() },
    })
    scheduler.start()
  })

  onBeforeUnmount(() => {
    scheduler?.stop()
    scheduler = null
  })

  return {
    resetBaseline: () => { scheduler?.resetBaseline() },
  }
}
