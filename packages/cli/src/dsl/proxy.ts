import type {
  HttpProxy,
  Hysteria2Proxy,
  ShadowsocksProxy,
  Socks5Proxy,
  TrojanProxy,
  TuicProxy,
  VlessProxy,
  VmessProxy,
  WireguardProxy
} from '@/types/mihomo'

type OmitType<T> = Omit<T, 'type'>

export const proxy = {
  vless<D extends string = string>(opts: OmitType<VlessProxy<D>>): VlessProxy<D> {
    return { type: 'vless', udp: true, tls: true, ...opts }
  },
  ss<D extends string = string>(opts: OmitType<ShadowsocksProxy<D>>): ShadowsocksProxy<D> {
    return { type: 'ss', udp: true, ...opts }
  },
  trojan<D extends string = string>(opts: OmitType<TrojanProxy<D>>): TrojanProxy<D> {
    return { type: 'trojan', udp: true, ...opts }
  },
  vmess<D extends string = string>(opts: OmitType<VmessProxy<D>>): VmessProxy<D> {
    return { type: 'vmess', udp: true, ...opts }
  },
  hysteria2<D extends string = string>(opts: OmitType<Hysteria2Proxy<D>>): Hysteria2Proxy<D> {
    return { type: 'hysteria2', ...opts }
  },
  tuic<D extends string = string>(opts: OmitType<TuicProxy<D>>): TuicProxy<D> {
    return { type: 'tuic', ...opts }
  },
  wireguard<D extends string = string>(opts: OmitType<WireguardProxy<D>>): WireguardProxy<D> {
    return { type: 'wireguard', udp: true, ...opts }
  },
  socks5<D extends string = string>(opts: OmitType<Socks5Proxy<D>>): Socks5Proxy<D> {
    return { type: 'socks5', udp: true, ...opts }
  },
  http<D extends string = string>(opts: OmitType<HttpProxy<D>>): HttpProxy<D> {
    return { type: 'http', ...opts }
  }
}
