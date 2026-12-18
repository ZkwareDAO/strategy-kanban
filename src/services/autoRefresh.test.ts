import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AutoRefreshScheduler } from './autoRefresh'

function setVisibility(value: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value })
  document.dispatchEvent(new Event('visibilitychange'))
}

async function flush() {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('AutoRefreshScheduler', () => {
  let scheduler: AutoRefreshScheduler | null = null

  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  })

  afterEach(() => {
    scheduler?.stop()
    scheduler = null
    vi.useRealTimers()
  })

  it('探针未变化时不触发 onChange，变化后只触发一次', async () => {
    const probe = vi.fn(async () => 'day,updated_at\n20261218,2026-12-18T00:00:00Z\n')
    const onChange = vi.fn(async () => {})
    scheduler = new AutoRefreshScheduler({ probe, onChange, intervalMs: 30000 })
    scheduler.start()
    await flush()
    expect(onChange).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(30000)
    expect(onChange).not.toHaveBeenCalled()
    probe.mockResolvedValue('day,updated_at\n20261218,2026-12-18T00:01:00Z\n')
    await vi.advanceTimersByTimeAsync(30000)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('enabled=false 时不启动也不发探针', async () => {
    const probe = vi.fn(async () => 'catalog')
    scheduler = new AutoRefreshScheduler({
      probe, onChange: vi.fn(), intervalMs: 30000, enabled: false,
    })
    scheduler.start()
    await flush()
    scheduler.resetBaseline()
    await flush()
    expect(probe).not.toHaveBeenCalled()
  })

  it('stop 中止在途探针并传递 abort signal', async () => {
    let signal: AbortSignal | undefined
    let release: ((value: string) => void) | undefined
    const probe = vi.fn((abortSignal?: AbortSignal) => {
      signal = abortSignal
      return new Promise<string>((resolve) => { release = resolve })
    })
    scheduler = new AutoRefreshScheduler({ probe, onChange: vi.fn(), intervalMs: 30000 })
    scheduler.start()
    await flush()
    expect(signal).toBeDefined()
    scheduler.stop()
    expect(signal?.aborted).toBe(true)
    release?.('catalog')
  })

  it('intervalMs=0 关闭自动刷新且不发探针', async () => {
    const probe = vi.fn(async () => 'catalog')
    const onStatus = vi.fn()
    scheduler = new AutoRefreshScheduler({ probe, onChange: vi.fn(), intervalMs: 0, onStatus })
    scheduler.start()
    await vi.advanceTimersByTimeAsync(60000)
    expect(probe).not.toHaveBeenCalled()
    expect(onStatus).toHaveBeenCalledWith('off')
  })

  it('后台暂停计时，回前台立即探测', async () => {
    const probe = vi.fn(async () => 'catalog')
    scheduler = new AutoRefreshScheduler({ probe, onChange: vi.fn(), intervalMs: 30000 })
    scheduler.start()
    await flush()
    expect(probe).toHaveBeenCalledTimes(1)

    setVisibility('hidden')
    await vi.advanceTimersByTimeAsync(60000)
    expect(probe).toHaveBeenCalledTimes(1)

    setVisibility('visible')
    await flush()
    expect(probe).toHaveBeenCalledTimes(2)
  })

  it('探针 404/空值后静默停用自动刷新并标记 unavailable', async () => {
    const probe = vi.fn(async () => null)
    const onStatus = vi.fn()
    scheduler = new AutoRefreshScheduler({ probe, onChange: vi.fn(), intervalMs: 30000, onStatus })
    scheduler.start()
    await flush()
    expect(onStatus).toHaveBeenCalledWith('unavailable')
    await vi.advanceTimersByTimeAsync(90000)
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it('网络错误不停用调度器，下一轮继续探测', async () => {
    const probe = vi.fn(async () => ({ text: null, status: 'error' as const }))
    const onStatus = vi.fn()
    scheduler = new AutoRefreshScheduler({ probe, onChange: vi.fn(), intervalMs: 30000, onStatus })
    scheduler.start()
    await flush()
    expect(onStatus).not.toHaveBeenCalledWith('unavailable')
    probe.mockResolvedValue({ text: 'catalog', status: 'ok' as const })
    await vi.advanceTimersByTimeAsync(30000)
    expect(probe).toHaveBeenCalledTimes(2)
    expect(onStatus).not.toHaveBeenCalledWith('unavailable')
  })

  it('停止后返回的旧探针结果不能触发刷新', async () => {
    let resolveProbe: (value: string) => void = () => {}
    const probe = vi.fn(() => new Promise<string>((resolve) => { resolveProbe = resolve }))
    const onChange = vi.fn()
    scheduler = new AutoRefreshScheduler({ probe, onChange, intervalMs: 30000 })
    scheduler.start()
    scheduler.stop()
    resolveProbe('new catalog')
    await flush()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('resetBaseline 立即探测建立新日期基线，不触发多余重载', async () => {
    const probe = vi.fn(async () => 'date-17:files')
    const onChange = vi.fn(async () => {})
    scheduler = new AutoRefreshScheduler({ probe, onChange, intervalMs: 30000 })
    scheduler.start()
    await flush()
    expect(probe).toHaveBeenCalledTimes(1)
    expect(onChange).not.toHaveBeenCalled()

    probe.mockResolvedValue('date-18:files')
    scheduler.resetBaseline()
    await flush()
    // 立即建立新日期基线，不等下一个 30 秒定时器。
    expect(probe).toHaveBeenCalledTimes(2)
    expect(onChange).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(30000)
    expect(probe).toHaveBeenCalledTimes(3)
    expect(onChange).not.toHaveBeenCalled()

    probe.mockResolvedValue('date-18:files-changed')
    await vi.advanceTimersByTimeAsync(30000)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('resetBaseline 后文件在下次定时探测前出现，下一次探针触发一次重载', async () => {
    const probe = vi.fn(async () => 'missing:files')
    const onChange = vi.fn(async () => {})
    scheduler = new AutoRefreshScheduler({ probe, onChange, intervalMs: 30000 })
    scheduler.start()
    await flush()
    scheduler.resetBaseline()
    await flush()
    expect(probe).toHaveBeenCalledTimes(2)
    expect(onChange).not.toHaveBeenCalled()

    probe.mockResolvedValue('ok:files-appeared')
    await vi.advanceTimersByTimeAsync(30000)
    expect(onChange).toHaveBeenCalledTimes(1)
  })
})
