import { defineBase, mergeGroups, type ProxiesDef } from '@mihomo-config/cli'
import { group } from '@/dsl'
import { mergeBaseRoutes, mergeProxies, type PrivateProfileOverlay } from '@/overlay'

export function createBase(proxies?: ProxiesDef, overlay?: PrivateProfileOverlay) {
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

  const routes = [
    { ruleset: 'tailscale', target: 'DIRECT' },
    { ruleset: 'cloudflared', target: 'DIRECT' },
    { ruleset: 'ai', target: 'AI 服务' },
    { ruleset: 'direct', target: '自动直连' },
    { ruleset: 'proxy', target: '选择代理' },
    { rule: 'GEOIP,private,no-resolve', target: 'DIRECT' },
    { rule: 'GEOIP,cn,no-resolve', target: 'DIRECT' },
    { match: '选择代理' }
  ]

  return defineBase({
    proxies: mergeProxies(proxies, overlay?.proxies),

    general: {
      'mixed-port': 7890,
      'allow-lan': true,
      'bind-address': '*',
      'find-process-mode': 'strict',
      'unified-delay': true,
      'tcp-concurrent': true,
      'log-level': 'warning',
      ipv6: true,
      'external-controller': '127.0.0.1:9090',
      profile: {
        'store-selected': true,
        'store-fake-ip': true
      },
      'geodata-mode': true,
      'geodata-loader': 'memconservative',
      'geo-auto-update': true,
      'geo-update-interval': 24,
      'geox-url': {
        geoip: 'https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geoip.dat',
        geosite: 'https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geosite.dat',
        mmdb: 'https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/country.mmdb',
        asn: 'https://cdn.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/GeoLite2-ASN.mmdb'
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
      listen: '0.0.0.0:1053',
      ipv6: true,
      'enhanced-mode': 'fake-ip',
      'fake-ip-range': '198.18.0.1/16',
      'fake-ip-filter-mode': 'blacklist',
      'cache-algorithm': 'arc',
      'respect-rules': true,
      'fake-ip-filter': [
        '*.lan',
        '*.localdomain',
        '*.example',
        '*.localhost',
        '*.local',
        '*.home.arpa',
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
      'default-nameserver': ['119.29.29.29', '223.5.5.5'],
      nameserver: ['https://doh.pub/dns-query', 'https://dns.alidns.com/dns-query'],
      'proxy-server-nameserver': ['https://doh.pub/dns-query', 'https://dns.alidns.com/dns-query'],
      'nameserver-policy': {
        'geosite:cn': ['https://doh.pub/dns-query', 'https://dns.alidns.com/dns-query'],
        'geosite:private': ['https://doh.pub/dns-query', 'https://dns.alidns.com/dns-query'],
        'geosite:gfw': ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'],
        '+.google.com': ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'],
        '+.youtube.com': ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'],
        '+.twitter.com': ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'],
        '+.x.com': ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'],
        '+.github.com': ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query']
      },
      fallback: ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'],
      'fallback-filter': {
        geoip: true,
        'geoip-code': 'CN',
        ipcidr: ['240.0.0.0/4', '0.0.0.0/32', '127.0.0.1/32'],
        domain: ['+.google.com', '+.facebook.com', '+.youtube.com', '+.twitter.com', '+.x.com']
      }
    },

    sniffer: {
      enable: true,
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
        '+.apple.com',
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
