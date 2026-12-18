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
})
