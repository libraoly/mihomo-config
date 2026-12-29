# mihomo-config

![Node.js](https://img.shields.io/badge/Node.js-%3E%3D26-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7.1-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite+](https://img.shields.io/badge/Vite%2B-1.11-646CFF?style=flat-square&logo=vite&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-%3E%3D12-F69220?style=flat-square&logo=pnpm&logoColor=white)
![Secrets](https://img.shields.io/badge/Secrets-age--encryption-4B5563?style=flat-square)
![Mihomo](https://img.shields.io/badge/Mihomo%20%2F%20Concord-.mrs%20IaC-0F766E?style=flat-square)

将个人 Mihomo / Concord（如 FlClash）代理配置与规则集作为基础设施代码（IaC）管理的纯 TypeScript 声明式脚手架。开源可 Fork、公私彻底分离、固定规则集骨架支持规则热更新，并兼容 `.mrs` 二进制规则集格式。

## 核心理念

- **声明式配置即代码**：通过强类型 DSL（`defineConfig`、`defineBase`、`defineProfile`、`defineProxies`、`defineRuleset`、`defineFragment`、`group.patch`）编写节点、策略组、规则片段、规则集与多环境覆写，替代手工维护大段 YAML。
- **固定配置骨架 + 规则热更新**：每个公共规则集与按 profile 聚合的 `custom-<profile>-{direct,proxy,fakeip}` 均产出固定槽位文件（空集使用 RFC 保留占位条目兜底）。增删自定义规则或公开 `fake-ip-filter` 只需重新发布 Release 规则集，客户端按 `interval` 自动拉取，无需重生成配置文件。
- **`.mrs` 优先，双格式同时发布**：`mhc rules` 会为 `domain`、`ipcidr` 与 `fakeip` 规则集同时生成 `.yaml`（便于排查与复用）及经 `mihomo convert-ruleset` 编译的 `.mrs` v1（zstd），`classical` 输出 `.yaml`；生成配置默认引用 `.mrs`（`classical` 引用 `.yaml`）并强制附加 `no-resolve` 避免意外 DNS 解析；构建期按 mihomo 与 Concord 规范校验 DomainSet 通配符、CIDR 与 `# TOTAL` 完整性。
- **公开仓库承载私有配置**：真实节点、订阅地址、Controller 密钥、私有策略组与私有规则统一写入已加入 `.gitignore` 的 `src/secrets.local.ts`，经 `age` 加密为 `src/secrets.local.ts.age` 提交至 Git。
- **默认 Fail-Fast**：配置字段缺失、加密归档解密失败、引用未定义节点/策略组/规则集、策略组缺少节点来源、`dialer-proxy` 或策略组循环引用、自定义 direct/proxy 规则冲突、上游规则拉取或完整性校验失败均直接报错中止。

## 仓库架构与数据流

```text
mihomo-config/
├── packages/
│   ├── cli/                        # `@mihomo-config/cli`：纯净 DSL 工厂、规则管道、.mrs 转换、静态校验器与 age 密钥管理
│   └── config/                     # `@mihomo-config/config`：个人配置工程
│       ├── mihomo.config.ts        # 唯一读取环境变量与装配各命令配置的入口
│       └── src/
│           ├── dsl.ts              # 个人 DSL 预设（createDSL 与上游规则 helper）
│           ├── overlay.ts          # PrivateBundle 类型与节点/路由合并逻辑
│           ├── base.ts             # 公共 DNS / TUN / Sniffer / 策略组与基础路由骨架
│           ├── custom/             # 自定义规则片段（tailscale、cloudflared、direct-ports）
│           ├── profiles/           # 多环境配置（如 home、work）
│           ├── rulesets/           # 公共上游规则集定义（direct、proxy、ai）
│           └── secrets.example.ts  # 脱敏私有配置模板
├── .github/workflows/deploy.yml    # 公开规则集自动构建、mihomo -t 校验与 Release 发布流水线
└── vite.config.ts                  # Vite+ 统一配置（Oxfmt / Type-Aware Oxlint / Vitest）
```

```mermaid
flowchart LR
  subgraph CI["公开规则流水线（GitHub Actions）"]
    R["src/rulesets + src/custom + src/profiles"] -->|"mhc rules + mihomo convert-ruleset"| G["GitHub Release (rules: .mrs / .yaml)"]
  end

  subgraph Local["本地配置构建流"]
    B["src/base + src/profiles"] --> C["mhc config（编译 + 静态校验）"]
    S["secrets.local.ts / .age"] --> C
    C --> Y["output/profiles/*.yaml"]
  end

  G -->|"PROVIDER_BASE_URL 拉取"| Client["Mihomo / Concord 客户端"]
  Y -->|"导入或加载"| Client
```

## 工作流

### 1. Fork 后首次配置

前置要求：Node >= 26.0.0、pnpm >= 12.0.0；构建 `.mrs` 规则集所需的 `mihomo` 二进制会在首次执行 `mhc rules` / `build:rules` 时自动下载并缓存到项目根目录 `.tmp/mihomo`（也可通过 `.env` 中的 `MIHOMO_BIN` 或 `MIHOMO_VERSION` 覆盖）。

```bash
# 安装依赖并打包 CLI 引擎
vp install && pnpm run pack

# 可选：复制 .env.example 为 .env 并填写 PROVIDER_BASE_URL 等环境变量
cp .env.example .env

# 生成 age 密钥（默认保存至 ~/.config/sops/age/keys.txt，已有可跳过）
pnpm mhc secrets keygen

# 从脱敏模板初始化本地私有配置模块 packages/config/src/secrets.local.ts
pnpm mhc secrets init

# 编辑 secrets.local.ts 填入真实节点、订阅、controllerSecret 与私有规则后，加密归档
pnpm mhc secrets lock

# 无密钥试跑示例模板，验证本地配置构建链路
PROVIDER_BASE_URL=https://github.com/<owner>/<repo>/releases/download/rules pnpm mhc config --profile work --allow-example-secrets

# 正式生成全部环境配置（无需本地提前生成规则文件）
PROVIDER_BASE_URL=https://github.com/<owner>/<repo>/releases/download/rules pnpm run build:config
```

### 2. 日常维护与多机同步

- **调整自定义规则 / `fake-ip-filter`**：编辑 `src/custom/`、`src/base.ts`（`custom` / `fake-ip-filter`）或 `src/profiles/`（`custom`）后推送至 `main`，CI 会更新 Release 上的 `custom-<profile>-*` 产物，客户端自动热更新，无需重生成配置文件。
- **修改私有配置**：更新 `packages/config/src/secrets.local.ts` 后，运行 `pnpm mhc secrets status` 检查一致性，执行 `pnpm mhc secrets lock` 同步密文再提交 Git。
- **跨设备恢复**：将 age 私钥放回 `~/.config/sops/age/keys.txt` 或通过 `AGE_SECRET_KEY` / `AGE_KEY_FILE` 指定，运行 `pnpm mhc secrets unlock` 还原明文；也可直接运行 `pnpm run build:config` 在内存中解密并生成 YAML。

### 3. CI 规则自动发布

推送到 `main` 分支、手动触发或每日 UTC 00:00，[deploy.yml](.github/workflows/deploy.yml) 会自动执行：

1. 运行 `vp check --deny-warnings && pnpm typecheck && pnpm test`。
2. 打包 CLI 并运行 `mhc rules`（自动下载对应版本 `mihomo` 至 `.tmp/mihomo`）构建公共与按 profile 聚合的自定义 `rule-providers`（`.mrs` / `.yaml`）。
3. 使用 `secrets.example.ts` 生成试跑配置，挂载刚构建的规则产物并执行 `./.tmp/mihomo -t` 完成内核级加载校验。
4. 将 `packages/config/output/rules` 发布到滚动 GitHub Release（tag `rules`），自动覆盖产物、生成统计表格并清理过期附件。

## 个人化定制指南

| 定制内容                                 | 对应文件                                                                         | 说明                                                       |
| ---------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 测速地址、图标库、地区正则、上游规则源   | [packages/config/src/dsl.ts](packages/config/src/dsl.ts)                         | 通过 `createDSL` 注入全局预设与 `mcx` / `bm7` helper       |
| 公共 DNS、TUN、Sniffer、策略组与路由骨架 | [packages/config/src/base.ts](packages/config/src/base.ts)                       | 定义跨环境共享的底座配置、公共 `custom` 与固定路由骨架     |
| 自定义规则片段                           | [packages/config/src/custom/index.ts](packages/config/src/custom/index.ts)       | 按功能维护 `defineFragment`，构建期聚合至各 profile 规则集 |
| 多环境差异配置                           | [packages/config/src/profiles/index.ts](packages/config/src/profiles/index.ts)   | 组合 `home`、`work` 的 `custom`、`blockQuic` 与私人叠加层  |
| 私有节点、订阅、API 密钥与私有规则       | [packages/config/src/secrets.example.ts](packages/config/src/secrets.example.ts) | 参照模板在 `src/secrets.local.ts` 中编写并加密             |
| 公开上游规则集                           | [packages/config/src/rulesets/index.ts](packages/config/src/rulesets/index.ts)   | 注册 `private`、`ai`、`proxy`、`direct` 等上游规则集       |
| 环境变量与输出路径                       | [packages/config/mihomo.config.ts](packages/config/mihomo.config.ts)             | 唯一读取 `process.env` 的配置装配入口                      |

## 命令与环境变量参考

### 常用命令

以下 CLI 与 npm 脚本均在仓库根目录执行：

| 命令                                                                                            | 用途                                                     |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `pnpm mhc rules [--allow-partial] [--mihomo-bin <path>] [--no-mrs]`                             | 构建公开与自定义 `rule-providers`；`--no-mrs` 仅用于调试 |
| `pnpm mhc config [-p <profile>] [--allow-example-secrets]`                                      | 编译并校验多环境 YAML；缺密钥时需显式允许试跑示例        |
| `pnpm mhc all [-p <profile>] [--allow-partial] [--allow-example-secrets] [--mihomo-bin <path>]` | 依次构建规则集与多环境配置                               |
| `pnpm mhc secrets <keygen\|init\|lock\|unlock\|status>`                                         | 生成密钥、初始化本地模板、加解密归档及检查同步状态       |
| `pnpm run pack`                                                                                 | 使用 tsdown 打包 `@mihomo-config/cli`                    |
| `pnpm run build:rules` / `pnpm run build:config` / `pnpm run build`                             | 先打包 CLI 再执行对应构建任务                            |
| `vp check --deny-warnings && pnpm typecheck && pnpm test`                                       | 格式化检查、类型感知 Lint、TS 7.1 类型检查与 Vitest 单测 |

### 环境变量

支持在项目根目录或 `packages/config` 目录下通过 `.env` / `.env.local` 提供环境变量（优先级：`Shell 环境变量 > packages/config/.env.local > packages/config/.env > .env.local > .env`），所有环境变量仅在 [packages/config/mihomo.config.ts](packages/config/mihomo.config.ts) 中读取，参考模板见 [.env.example](.env.example)：

| 变量名              | 是否必填                   | 用途                                                                                                                                   |
| ------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `PROVIDER_BASE_URL` | 构建 `config` / `all` 必填 | 公开 `rule-providers` 远程基准 URL，通常指向 GitHub Release 下载地址（如 `https://github.com/<owner>/<repo>/releases/download/rules`） |
| `MIHOMO_BIN`        | 可选                       | 覆盖 `mihomo` 可执行文件路径；未设置时自动下载并缓存至 `.tmp/mihomo`                                                                   |
| `MIHOMO_VERSION`    | 可选                       | 自动下载的 `mihomo` 版本号（默认 `v1.19.36`）                                                                                          |
| `AGE_RECIPIENT`     | 可选                       | `lock` 加密时显式指定 age 公钥                                                                                                         |
| `AGE_SECRET_KEY`    | 可选                       | 直接以字符串传入 age 私钥，适合无明文私钥落盘环境                                                                                      |
| `AGE_KEY_FILE`      | 可选                       | 自定义 age 私钥文件路径，默认兼容 `~/.config/sops/age/keys.txt`                                                                        |
