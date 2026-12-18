import { describe, expect, it } from 'vite-plus/test'
import { createDSL, mergeGroups } from '@/dsl/create'

describe('createDSL', () => {
  it('injects custom iconBaseUrl, defaultTestUrl, and regions without leaking include-all', () => {
    const { group, provider } = createDSL({
      defaultTestUrl: 'https://cp.cloudflare.com/generate_204',
      iconBaseUrl: 'https://icons.example.com/color',
      regions: {
        JP: { icon: 'Japan', filter: /JP|日本/i, interval: 900, tolerance: 30 }
      }
    })

    const jpAll = group.region('JP', 'JP')
    expect(jpAll['include-all']).toBe(true)
    expect(jpAll.icon).toBe('https://icons.example.com/color/Japan.png')
    expect(jpAll.url).toBe('https://cp.cloudflare.com/generate_204')
    expect(jpAll.filter).toBe('(?i)JP|日本')
    expect(jpAll.interval).toBe(900)
    expect(jpAll.tolerance).toBe(30)

    const jpProvidersOnly = group.region('JP-Sub', 'JP', { includeAllProviders: true })
    expect(jpProvidersOnly['include-all']).toBeUndefined()
    expect(jpProvidersOnly['include-all-providers']).toBe(true)

    const sub = provider.http('MySub', 'https://sub.example.com', {
      header: { 'User-Agent': 'mihomo', Accept: ['*/*'] }
    })
    expect(sub['health-check']?.url).toBe('https://cp.cloudflare.com/generate_204')
    expect(sub.header).toEqual({ 'User-Agent': ['mihomo'], Accept: ['*/*'] })
  })

  it('throws when shorthand icon is used without iconBaseUrl, and allows full URLs', () => {
    const { group } = createDSL()
    expect(() => group.select('Proxy', { icon: 'Proxy' })).toThrow(/iconBaseUrl/)

    const g = group.select('Proxy', { icon: 'https://icons.example.com/Proxy.png' })
    expect(g.icon).toBe('https://icons.example.com/Proxy.png')
  })

  it('throws when urlTest or provider.http lacks both explicit url and defaultTestUrl', () => {
    const { group, provider } = createDSL()
    expect(() => group.urlTest('Auto')).toThrow(/defaultTestUrl/)
    expect(() => provider.http('Sub', 'https://sub.example.com')).toThrow(/defaultTestUrl/)

    expect(group.urlTest('Auto', { url: 'https://example.com/204' }).url).toBe('https://example.com/204')
    expect(
      provider.http('Sub', 'https://sub.example.com', { healthCheckUrl: 'https://example.com/204' })['health-check']
        ?.url
    ).toBe('https://example.com/204')
  })

  it('patches existing proxy groups explicitly without overwriting defaults and fails on unknown groups', () => {
    const { group } = createDSL({
      defaultTestUrl: 'https://example.com/204',
      iconBaseUrl: 'https://icons.example.com/color'
    })

    const base = [
      group.urlTest('自动选择', {
        icon: 'Speedtest',
        includeAllProxies: true,
        includeAllProviders: true,
        filter: /HK|SG/i,
        interval: 600,
        tolerance: 80
      })
    ]

    const patched = mergeGroups(base, [
      group.patch('自动选择', {
        exclude: /Relay|Work/i,
        includeAllProxies: false,
        filter: null
      })
    ])

    expect(patched[0]).toEqual({
      name: '自动选择',
      type: 'url-test',
      icon: 'https://icons.example.com/color/Speedtest.png',
      'include-all-providers': true,
      'exclude-filter': '(?i)Relay|Work',
      url: 'https://example.com/204',
      interval: 600,
      tolerance: 80,
      lazy: true,
      timeout: 5000
    })

    expect(() => mergeGroups(base, [group.patch('不存在的组', { exclude: /foo/ })], 'work')).toThrow(
      /\[work\] 策略组补丁 "不存在的组" 找不到同名基础策略组/
    )
  })
})
