import { defineBase, mergeGroups, type ProxiesDef, type RouteEntry } from '@mihomo-config/cli'
import { cloudflared, tailscale } from '@/custom'
import { group } from '@/dsl'
import { mergeBaseRoutes, mergeProxies, type PrivateProfileOverlay } from '@/overlay'

export function createBase(proxies?: ProxiesDef, overlay?: PrivateProfileOverlay, controllerSecret?: string) {
  const groups = [
    group.select('选择代理', {
      icon: 'Proxy',
      proxies: ['自动选择', 'SG 新加坡', 'US 美国', '故障转移'],
      includeAllProxies: true,
      includeAllProviders: true,
      default: '自动选择'
    }),
    group.urlTest('自动选择', {
      icon: 'Speedtest',
      includeAllProxies: true,
      includeAllProviders: true,
      exclude: /Relay|Direct/i
    }),
    group.fallback('故障转移', {
      icon: 'Available',
      proxies: ['自动选择'],
      includeAllProviders: true
    }),
    group.region('SG 新加坡', 'SG', { includeAllProviders: true }),
    group.region('US 美国', 'US', { includeAllProviders: true }),
    group.select('AI 服务', {
      icon: 'AI',
      proxies: ['选择代理', '自动选择', 'SG 新加坡', 'US 美国', '故障转移'],
      default: '选择代理'
    }),
    group.select('自动直连', {
      icon: 'Direct',
      proxies: ['DIRECT', '选择代理'],
      default: 'DIRECT'
    })
  ]

  const routes: RouteEntry[] = [
    { ruleset: 'private', target: 'DIRECT', behaviors: ['domain', 'ip'] },
    { rule: 'GEOIP,private', target: 'DIRECT' },
    { custom: 'proxy', target: '选择代理', behaviors: ['domain', 'ip', 'classical'] },
    { custom: 'direct', target: 'DIRECT', behaviors: ['domain', 'ip', 'classical'] },
    { ruleset: 'ai', target: 'AI 服务', behaviors: ['domain', 'classical'] },
    { ruleset: 'proxy', target: '选择代理', behaviors: ['domain', 'classical'] },
    { ruleset: 'direct', target: '自动直连', behaviors: ['domain', 'classical'] },
    { ruleset: 'ai', target: 'AI 服务', behaviors: ['ip'] },
    { ruleset: 'proxy', target: '选择代理', behaviors: ['ip'] },
    { ruleset: 'direct', target: '自动直连', behaviors: ['ip'] },
    { rule: 'GEOIP,cn', target: '自动直连', noResolve: true },
    { match: '选择代理' }
  ]

  return defineBase({
    proxies: mergeProxies(proxies, overlay?.proxies),

    custom: {
      direct: [tailscale, cloudflared],
      proxy: ['DOMAIN-SUFFIX,day.app']
    },

    blockQuic: false,

    general: {
      'mixed-port': 7890,
      'allow-lan': false,
      'find-process-mode': 'strict',
      'unified-delay': true,
      'tcp-concurrent': true,
      'log-level': 'warning',
      ipv6: true,
      'external-controller': '127.0.0.1:9090',
      ...(controllerSecret ? { secret: controllerSecret } : {}),
      profile: {
        'store-selected': true,
        'store-fake-ip': true
      },
      'geodata-mode': false,
      'geo-auto-update': true,
      'geo-update-interval': 24,
      'geox-url': {
        mmdb: 'https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/country.mmdb',
        asn: 'https://fastly.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/GeoLite2-ASN.mmdb'
      },
      'keep-alive-idle': 600,
      'keep-alive-interval': 15
    },

    tun: {
      enable: false,
      stack: 'mixed',
      'dns-hijack': ['any:53', 'tcp://any:53'],
      'auto-route': true,
      'auto-detect-interface': true,
      'auto-redirect': false,
      'strict-route': false,
      device: 'utun111'
    },

    dns: {
      enable: true,
      listen: '127.0.0.1:1053',
      ipv6: true,
      'enhanced-mode': 'fake-ip',
      'fake-ip-range': '198.18.0.1/16',
      'fake-ip-range6': 'fdfe:dcba:9876::1/64',
      'fake-ip-filter-mode': 'blacklist',
      'cache-algorithm': 'arc',
      'respect-rules': true,
      'fake-ip-filter': [
        '+.lan',
        '+.localdomain',
        '+.example',
        '+.localhost',
        '+.local',
        '+.home.arpa',
        'time.*.com',
        'time.*.gov',
        'time.*.edu.cn',
        'time.*.apple.com',
        'time-ios.apple.com',
        'ntp.*.com',
        '*.time.edu.cn',
        '*.ntp.org.cn',
        '+.pool.ntp.org',
        'msftconnecttest.com',
        'msftncsi.com',
        '*.msftconnecttest.com',
        '*.msftncsi.com',
        'localhost.ptlogin2.qq.com',
        '*.id.qq.com',
        '*.ptlogin2.qq.com',
        'captive.apple.com',
        'detectportal.firefox.com',
        'connectivitycheck.gstatic.com',
        'connectivitycheck.android.com',
        'clients3.google.com',
        'clients4.google.com',
        '+.stun.*',
        '+.stun.*.*',
        '+.stun.*.*.*',
        '+.srv.nintendo.net',
        '+.stun.playstation.net',
        'xbox.*.microsoft.com',
        '+.xboxlive.com'
      ],
      'default-nameserver': ['https://223.5.5.5/dns-query', 'https://1.12.12.12/dns-query'],
      'proxy-server-nameserver': ['https://223.5.5.5/dns-query', 'https://1.12.12.12/dns-query'],
      'direct-nameserver': ['https://223.5.5.5/dns-query', 'https://1.12.12.12/dns-query'],
      'direct-nameserver-follow-policy': true,
      nameserver: ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'],
      'nameserver-policy': {
        'rule-set:private-domain': ['system'],
        'rule-set:custom-direct-domain,direct-domain': ['https://223.5.5.5/dns-query', 'https://1.12.12.12/dns-query']
      }
    },

    sniffer: {
      enable: true,
      'force-dns-mapping': true,
      'parse-pure-ip': true,
      'override-destination': true,
      sniff: {
        HTTP: { ports: [80, 8080, 8880], 'override-destination': true },
        TLS: { ports: [443, 8443] },
        QUIC: { ports: [443, 8443] }
      },
      'force-domain': [
        '+.v2ex.com',
        '+.netflix.com',
        '+.nflxvideo.net',
        '+.amazonaws.com',
        '+.media.dssott.com',
        '+.hbo.com',
        '+.hbomaxcdn.com',
        '+.tiktok.com'
      ],
      'skip-domain': [
        '+.push.apple.com',
        'Mijia Cloud',
        'dlg.io.mi.com',
        '+.oray.com',
        '+.sunlogin.net',
        '+.crashlytics.com'
      ]
    },

    groups: mergeGroups(groups, overlay?.groups, 'base'),

    routes: mergeBaseRoutes(routes, overlay)
  })
}
