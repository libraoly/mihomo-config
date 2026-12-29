export const RULE_TYPES = [
  'DOMAIN',
  'DOMAIN-SUFFIX',
  'DOMAIN-KEYWORD',
  'DOMAIN-WILDCARD',
  'DOMAIN-REGEX',
  'GEOSITE',
  'IP-CIDR',
  'IP-CIDR6',
  'IP-SUFFIX',
  'IP-ASN',
  'GEOIP',
  'SRC-GEOIP',
  'SRC-IP-ASN',
  'SRC-IP-CIDR',
  'SRC-IP-SUFFIX',
  'DST-PORT',
  'SRC-PORT',
  'IN-PORT',
  'IN-TYPE',
  'IN-USER',
  'IN-NAME',
  'PROCESS-PATH',
  'PROCESS-PATH-WILDCARD',
  'PROCESS-PATH-REGEX',
  'PROCESS-NAME',
  'PROCESS-NAME-WILDCARD',
  'PROCESS-NAME-REGEX',
  'UID',
  'NETWORK',
  'DSCP',
  'AND',
  'OR',
  'NOT',
  'SUB-RULE',
  'MATCH'
] as const

export type RuleType = (typeof RULE_TYPES)[number]

export const DEMOTE_TYPES = ['domain', 'ip', 'classical'] as const
export type DemoteType = (typeof DEMOTE_TYPES)[number]

export interface SmuxConfig {
  enabled?: boolean
  protocol?: 'smux' | 'yamux' | 'h2mux'
  'max-connections'?: number
  'min-streams'?: number
  'max-streams'?: number
  statistic?: boolean
  'only-tcp'?: boolean
  padding?: boolean
}

export interface ProxyNodeBase<DialerProxy extends string = string> {
  name: string
  server: string
  port: number
  udp?: boolean
  'ip-version'?: 'dual' | 'ipv4' | 'ipv6' | 'ipv4-prefer' | 'ipv6-prefer'
  'interface-name'?: string
  'routing-mark'?: number
  tfo?: boolean
  mptcp?: boolean
  'dialer-proxy'?: DialerProxy
  smux?: SmuxConfig
}

export type Alpn = 'h2' | 'http/1.1' | 'h3'

export interface TlsFields {
  tls?: boolean
  sni?: string
  servername?: string
  fingerprint?: string
  alpn?: Alpn[]
  'client-fingerprint'?: 'chrome' | 'firefox' | 'safari' | 'ios' | 'android' | 'edge' | '360' | 'qq' | 'random'
  'skip-cert-verify'?: boolean
  'reality-opts'?: {
    'public-key'?: string
    'short-id'?: string
    'support-x25519mlkem768'?: boolean
  }
}

export interface WsOpts {
  path?: string
  headers?: Record<string, string>
  'max-early-data'?: number
  'early-data-header-name'?: string
}

export interface ShadowsocksProxy<DialerProxy extends string = string> extends ProxyNodeBase<DialerProxy> {
  type: 'ss'
  cipher: string
  password: string
  'udp-over-tcp'?: boolean
  plugin?: 'obfs' | 'v2ray-plugin' | 'gost-plugin' | 'shadow-tls' | 'restls' | 'kcptun'
  'plugin-opts'?: Record<string, unknown>
}

export interface VlessProxy<DialerProxy extends string = string> extends ProxyNodeBase<DialerProxy>, TlsFields {
  type: 'vless'
  uuid: string
  flow?: 'xtls-rprx-vision'
  'packet-encoding'?: 'packetaddr' | 'xudp'
  encryption?: string
  network?: 'tcp' | 'ws' | 'http' | 'h2' | 'grpc' | 'xhttp'
  'ws-opts'?: WsOpts
  'h2-opts'?: { host?: string[]; path?: string }
  'grpc-opts'?: { 'grpc-service-name'?: string }
  'xhttp-opts'?: Record<string, unknown>
}

export interface VmessProxy<DialerProxy extends string = string> extends ProxyNodeBase<DialerProxy>, TlsFields {
  type: 'vmess'
  uuid: string
  alterId: number
  cipher: 'auto' | 'none' | 'zero' | 'aes-128-gcm' | 'chacha20-poly1305'
  'packet-encoding'?: 'packetaddr' | 'xudp'
  network?: 'tcp' | 'ws' | 'http' | 'h2' | 'grpc'
  'ws-opts'?: WsOpts
  'grpc-opts'?: { 'grpc-service-name'?: string }
}

export interface TrojanProxy<DialerProxy extends string = string> extends ProxyNodeBase<DialerProxy>, TlsFields {
  type: 'trojan'
  password: string
  network?: 'tcp' | 'ws' | 'grpc'
  'ws-opts'?: WsOpts
  'grpc-opts'?: { 'grpc-service-name'?: string }
}

export interface Hysteria2Proxy<DialerProxy extends string = string> extends ProxyNodeBase<DialerProxy>, TlsFields {
  type: 'hysteria2'
  password?: string
  ports?: string
  'hop-interval'?: number
  up?: string | number
  down?: string | number
  obfs?: string
  'obfs-password'?: string
}

export interface TuicProxy<DialerProxy extends string = string> extends ProxyNodeBase<DialerProxy> {
  type: 'tuic'
  uuid: string
  password?: string
  token?: string
  'congestion-controller'?: string
  'reduce-rtt'?: boolean
  'fast-open'?: boolean
  sni?: string
  'skip-cert-verify'?: boolean
  alpn?: string[]
}

export interface WireguardProxy<DialerProxy extends string = string> extends Omit<
  ProxyNodeBase<DialerProxy>,
  'server' | 'port'
> {
  type: 'wireguard'
  server?: string
  port?: number
  ip?: string
  ipv6?: string
  'private-key': string
  'public-key'?: string
  'pre-shared-key'?: string
  'allowed-ips'?: string[]
  reserved?: string | number[]
  'persistent-keepalive'?: number
  mtu?: number
  'remote-dns-resolve'?: boolean
  dns?: string[]
}

export interface Socks5Proxy<DialerProxy extends string = string> extends ProxyNodeBase<DialerProxy>, TlsFields {
  type: 'socks5'
  username?: string
  password?: string
}

export interface HttpProxy<DialerProxy extends string = string> extends ProxyNodeBase<DialerProxy>, TlsFields {
  type: 'http'
  username?: string
  password?: string
  headers?: Record<string, string>
}

export type ProxyNode<DialerProxy extends string = string> =
  | ShadowsocksProxy<DialerProxy>
  | VlessProxy<DialerProxy>
  | VmessProxy<DialerProxy>
  | TrojanProxy<DialerProxy>
  | Hysteria2Proxy<DialerProxy>
  | TuicProxy<DialerProxy>
  | WireguardProxy<DialerProxy>
  | Socks5Proxy<DialerProxy>
  | HttpProxy<DialerProxy>

export interface ProxyGroup {
  name: string
  type: 'select' | 'url-test' | 'fallback' | 'load-balance' | 'relay'
  proxies?: string[]
  use?: string[]
  url?: string
  interval?: number
  tolerance?: number
  lazy?: boolean
  timeout?: number
  strategy?: 'consistent-hashing' | 'round-robin' | 'sticky-sessions'
  'disable-udp'?: boolean
  'max-failed-times'?: number
  'expected-status'?: string
  'include-all'?: boolean
  'include-all-proxies'?: boolean
  'include-all-providers'?: boolean
  filter?: string
  'exclude-filter'?: string
  'exclude-type'?: string
  icon?: string
  default?: string
  hidden?: boolean
}

export interface ProxyProvider {
  type: 'http' | 'file'
  url?: string
  interval?: number
  path?: string
  filter?: string
  'exclude-filter'?: string
  'health-check'?: {
    enable: boolean
    url: string
    interval: number
    timeout?: number
    lazy?: boolean
    'expected-status'?: string
  }
  proxy?: string
  header?: Record<string, string[]>
  override?: Record<string, unknown>
}

export interface RuleProvider {
  type: 'http' | 'file'
  behavior: 'domain' | 'ipcidr' | 'classical'
  url?: string
  path?: string
  interval?: number
  format?: 'yaml' | 'text' | 'mrs'
  proxy?: string
}

export interface TunConfig {
  enable?: boolean
  stack?: 'system' | 'gvisor' | 'mixed'
  'dns-hijack'?: string[]
  'auto-route'?: boolean
  'auto-detect-interface'?: boolean
  'auto-redirect'?: boolean
  'strict-route'?: boolean
  device?: string
  mtu?: number
  'route-exclude-address'?: string[]
  'route-address'?: string[]
  [key: string]: unknown
}

export interface SnifferConfig {
  enable?: boolean
  'force-dns-mapping'?: boolean
  'parse-pure-ip'?: boolean
  'override-destination'?: boolean
  sniff?: Record<string, { ports?: Array<number | string>; 'override-destination'?: boolean }>
  'force-domain'?: string[]
  'skip-domain'?: string[]
}

export interface DnsConfig {
  enable?: boolean
  listen?: string
  'enhanced-mode'?: 'fake-ip' | 'redir-host'
  'fake-ip-range'?: string
  'fake-ip-range6'?: string
  'fake-ip-filter'?: string[]
  'fake-ip-filter-mode'?: 'blacklist' | 'whitelist'
  'default-nameserver'?: string[]
  nameserver?: string[]
  'nameserver-policy'?: Record<string, string | string[]>
  'proxy-server-nameserver'?: string[]
  'direct-nameserver'?: string[]
  'direct-nameserver-follow-policy'?: boolean
  ipv6?: boolean
  'use-hosts'?: boolean
  'use-system-hosts'?: boolean
  hosts?: Record<string, string | string[]>
  'respect-rules'?: boolean
  'prefer-h3'?: boolean
  'cache-algorithm'?: 'lru' | 'arc'
  fallback?: string[]
  'fallback-filter'?: {
    geoip?: boolean
    'geoip-code'?: string
    geosite?: string[]
    ipcidr?: string[]
    domain?: string[]
  }
}

export interface MihomoConfig {
  port?: number
  'socks-port'?: number
  'redir-port'?: number
  'tproxy-port'?: number
  'mixed-port'?: number
  'allow-lan'?: boolean
  'bind-address'?: string
  'unified-delay'?: boolean
  'tcp-concurrent'?: boolean
  'find-process-mode'?: 'always' | 'strict' | 'off'
  'log-level'?: 'silent' | 'error' | 'warning' | 'info' | 'debug'
  ipv6?: boolean
  'global-client-fingerprint'?: string
  'external-controller'?: string
  'external-controller-cors'?: {
    'allow-origins'?: string[]
    'allow-private-network'?: boolean
  }
  secret?: string
  profile?: {
    'store-selected'?: boolean
    'store-fake-ip'?: boolean
  }
  tun?: TunConfig
  'geodata-mode'?: boolean
  'geodata-loader'?: string
  'geo-auto-update'?: boolean
  'geo-update-interval'?: number
  'geox-url'?: Record<string, string>
  'keep-alive-idle'?: number
  'keep-alive-interval'?: number
  dns?: DnsConfig
  sniffer?: SnifferConfig
  listeners?: Record<string, unknown>[]
  proxies?: ProxyNode[]
  'proxy-providers'?: Record<string, ProxyProvider>
  'proxy-groups'?: ProxyGroup[]
  'rule-providers'?: Record<string, RuleProvider>
  rules?: string[]
}
