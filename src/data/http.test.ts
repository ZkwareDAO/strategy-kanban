import { describe, it, expect, vi } from 'vitest'
import { createHttpClient } from '@/data/http'

function okResponse(body: string): Response {
  return new Response(body, { status: 200 })
}

describe('data/http', () => {
  it('returns text for a successful response', async () => {
    const fetchImpl = vi.fn(async () => okResponse('hello'))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })
    await expect(client.fetchText('/a.csv')).resolves.toBe('hello')
  })

  it('returns null for 404 and other non-ok responses', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 404 }))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })
    await expect(client.fetchText('/missing.csv')).resolves.toBeNull()
  })

  it('returns null when fetch throws', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('network down')
    })
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })
    await expect(client.fetchText('/a.csv')).resolves.toBeNull()
  })

  it('探针结果区分 404 与网络错误', async () => {
    const missingClient = createHttpClient({
      fetchImpl: async () => new Response('', { status: 404 }) as Response,
    })
    await expect(missingClient.fetchTextWithStatus('/catalog.csv')).resolves.toEqual({
      text: null,
      status: 'missing',
    })

    const errorClient = createHttpClient({
      fetchImpl: async () => { throw new Error('network down') },
    })
    await expect(errorClient.fetchTextWithStatus('/catalog.csv')).resolves.toEqual({
      text: null,
      status: 'error',
    })
  })

  it('严格 CSV 路径把 500 标为 error，旧 fetchCsv 仍保持空数组语义', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 500 }))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })
    await expect(client.fetchCsvWithStatus('/daily.csv')).resolves.toMatchObject({
      rows: [], status: 'error',
    })
    await expect(client.fetchCsv('/daily.csv')).resolves.toEqual([])
  })

  it('bypassCache 探针不读写共享 LRU 缓存', async () => {
    const fetchImpl = vi.fn(async () => okResponse('fresh'))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })

    await client.fetchText('/shared.csv')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    // 业务命中缓存；探针绕过缓存每次读源。
    await client.fetchTextWithStatus('/shared.csv', undefined, { bypassCache: true })
    await client.fetchTextWithStatus('/shared.csv', undefined, { bypassCache: true })
    expect(fetchImpl).toHaveBeenCalledTimes(3)
  })

  it('deduplicates concurrent requests for the same url', async () => {
    const fetchImpl = vi.fn(async () => okResponse('x'))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })

    const [a, b] = await Promise.all([client.fetchText('/a.csv'), client.fetchText('/a.csv')])

    expect(a).toBe('x')
    expect(b).toBe('x')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('caches successful responses', async () => {
    const fetchImpl = vi.fn(async () => okResponse('x'))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })

    await client.fetchText('/a.csv')
    await client.fetchText('/a.csv')

    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('does not cache failed responses', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(okResponse('x'))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })

    await expect(client.fetchText('/a.csv')).resolves.toBeNull()
    await expect(client.fetchText('/a.csv')).resolves.toBe('x')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('parses json and returns null on invalid json', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(okResponse('{"a":1}'))
      .mockResolvedValueOnce(okResponse('not json'))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })

    await expect(client.fetchJson<{ a: number }>('/a.json')).resolves.toEqual({ a: 1 })
    await expect(client.fetchJson('/b.json')).resolves.toBeNull()
  })

  it('parses csv rows', async () => {
    const fetchImpl = vi.fn(async () => okResponse('name,age\nJohn,30\n'))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })

    await expect(client.fetchCsv('/a.csv')).resolves.toEqual([{ name: 'John', age: '30' }])
  })

  it('returns empty csv for missing files', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 404 }))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })

    await expect(client.fetchCsv('/missing.csv')).resolves.toEqual([])
  })

  it('clearCache forces a refetch', async () => {
    const fetchImpl = vi.fn(async () => okResponse('x'))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })

    await client.fetchText('/a.csv')
    client.clearCache()
    await client.fetchText('/a.csv')

    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('探针带 signal 时不与共享 inFlight 合并，abort 不误伤业务请求', async () => {
    const pending: Array<(response: Response) => void> = []
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
      pending.push(resolve)
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('Aborted', 'AbortError'))
      })
    }))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })

    const business = client.fetchTextWithStatus('/shared.csv')
    const controller = new AbortController()
    const probe = client.fetchTextWithStatus('/shared.csv', controller.signal)
    expect(fetchImpl).toHaveBeenCalledTimes(2)

    controller.abort()
    await expect(probe).resolves.toEqual({ text: null, status: 'error' })
    pending[0](okResponse('business'))
    await expect(business).resolves.toEqual({ text: 'business', status: 'ok' })
  })

  it('带 signal 请求先发起时，后续业务请求仍独立读取不被 abort', async () => {
    const pending: Array<(response: Response) => void> = []
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
      pending.push(resolve)
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('Aborted', 'AbortError'))
      })
    }))
    const client = createHttpClient({ fetchImpl: fetchImpl as unknown as typeof fetch })

    const controller = new AbortController()
    const probe = client.fetchTextWithStatus('/shared.csv', controller.signal)
    const business = client.fetchTextWithStatus('/shared.csv')
    expect(fetchImpl).toHaveBeenCalledTimes(2)

    controller.abort()
    await expect(probe).resolves.toEqual({ text: null, status: 'error' })
    pending[1](okResponse('business'))
    await expect(business).resolves.toEqual({ text: 'business', status: 'ok' })
  })
})
