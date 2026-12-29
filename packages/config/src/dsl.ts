import { createDSL, type UpstreamSource } from '@mihomo-config/cli'

const BLACKMATRIX7_BASE = 'https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash'
const METACUBEX_BASE = 'https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo'

export function bm7(path: string, file?: string): UpstreamSource {
  const id = `bm7-${(file ?? path).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  const urls = file
    ? [`${BLACKMATRIX7_BASE}/${path}/${file}.yaml`]
    : [`${BLACKMATRIX7_BASE}/${path}/${path}_Classical.yaml`, `${BLACKMATRIX7_BASE}/${path}/${path}.yaml`]
  return {
    id,
    urls,
    format: 'yaml',
    behavior: 'classical'
  }
}

export function mcx(kind: 'geosite' | 'geoip', name: string): UpstreamSource {
  const id = `mcx-${kind}-${name.toLowerCase().replace(/[^a-z0-9!-]+/g, '-')}`
  return {
    id,
    urls: [`${METACUBEX_BASE}/${kind}/${name}.list`],
    format: 'list',
    behavior: kind === 'geosite' ? 'domain' : 'ipcidr'
  }
}

export const { group, provider, proxy } = createDSL({
  defaultTestUrl: 'https://www.gstatic.com/generate_204',
  iconBaseUrl: 'https://fastly.jsdelivr.net/gh/Koolson/Qure@master/IconSet/Color',
  regions: {
    HK: { icon: 'Hong_Kong', filter: '🇭🇰|HK|Hong|香港|港' },
    TW: { icon: 'Taiwan', filter: '🇹🇼|TW|Taiwan|台湾|台' },
    JP: { icon: 'Japan', filter: '🇯🇵|JP|Japan|日本|东京|大阪|日' },
    SG: { icon: 'Singapore', filter: '🇸🇬|SG|Sing|sing|新加坡|狮城|沪新|京新|深新|杭新|广新' },
    US: {
      icon: 'United_States',
      filter: '🇺🇸|US|USA|America|america|United States|美国|凤凰城|洛杉矶|西雅图|芝加哥|纽约|沪美|美'
    },
    EU: {
      icon: 'United_Nations',
      filter:
        '(?i)(🇬🇧|🇩🇪|🇫🇷|🇮🇹|🇪🇸|🇳🇱|🇧🇪|🇦🇹|🇨🇭|🇸🇪|🇳🇴|🇩🇰|🇫🇮|🇮🇪|🇵🇹|🇵🇱|uk|de|fr|it|es|nl|be|at|ch|se|no|dk|fi|ie|pt|pl|eu|europe|england|britain|germany|france|italy|spain|netherlands|belgium|austria|switzerland|sweden|norway|denmark|finland|ireland|portugal|poland|英国|德国|法国|意大利|西班牙|荷兰|比利时|奥地利|瑞士|瑞典|挪威|丹麦|芬兰|爱尔兰|葡萄牙|波兰)'
    }
  }
})
