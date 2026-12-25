#!/usr/bin/env node
import path from 'node:path'
import { defineCommand, runMain } from 'citty'
import { buildConfigs } from '@/builder/runner'
import { findDefaultConfigFile, loadConfig } from '@/config/load'
import { logger } from '@/core/logger'
import { buildRules } from '@/pipeline/runner'
import { getSecretsStatus, initSecrets, keygenSecrets, lockSecrets, unlockSecrets } from '@/secrets/loader'
import pkg from '../package.json' with { type: 'json' }

const sharedArgs = {
  config: {
    type: 'string',
    alias: 'c',
    description: '指定 mihomo.config.{ts,js} 路径'
  },
  outDir: {
    type: 'string',
    alias: 'o',
    description: '覆盖产物输出目录'
  }
} as const

const rulesCommand = defineCommand({
  meta: {
    name: 'rules',
    description: '构建公开 rule-providers'
  },
  args: {
    ...sharedArgs,
    'allow-partial': {
      type: 'boolean',
      default: false,
      description: '允许部分上游规则源拉取失败时继续输出'
    },
    'mihomo-bin': {
      type: 'string',
      description: '指定用于生成 .mrs 的 mihomo 可执行文件路径'
    },
    'no-mrs': {
      type: 'boolean',
      default: false,
      description: '跳过 .mrs 转换，仅输出 YAML（仅限本地调试）'
    }
  },
  async run({ args }) {
    const resolved = await loadConfig({
      configFile: args.config,
      outDir: args.outDir,
      command: 'rules'
    })
    logger.info(`已加载配置：${path.relative(process.cwd(), resolved.configFile ?? resolved.root)}`)
    await buildRules(resolved, {
      allowPartial: args['allow-partial'],
      mihomoBin: args['mihomo-bin'],
      noMrs: args['no-mrs']
    })
  }
})

const configCommand = defineCommand({
  meta: {
    name: 'config',
    description: '加载 TypeScript 密钥并生成多环境 mihomo 配置文件'
  },
  args: {
    ...sharedArgs,
    profile: {
      type: 'string',
      alias: 'p',
      description: '仅构建指定的环境名称'
    },
    'allow-example-secrets': {
      type: 'boolean',
      default: false,
      description: '缺失真实密钥模块时允许使用 secrets.example.ts 试跑'
    }
  },
  async run({ args }) {
    const resolved = await loadConfig({
      configFile: args.config,
      outDir: args.outDir,
      profile: args.profile,
      allowExampleSecrets: args['allow-example-secrets'],
      command: 'config'
    })
    logger.info(`已加载配置：${path.relative(process.cwd(), resolved.configFile ?? resolved.root)}`)
    await buildConfigs(resolved, {
      profile: args.profile
    })
  }
})

const allCommand = defineCommand({
  meta: {
    name: 'all',
    description: '先构建公开 rule-providers，再生成所有环境配置'
  },
  args: {
    ...sharedArgs,
    profile: {
      type: 'string',
      alias: 'p',
      description: '仅构建指定的环境名称'
    },
    'allow-partial': {
      type: 'boolean',
      default: false,
      description: '允许部分上游规则源拉取失败时继续输出'
    },
    'allow-example-secrets': {
      type: 'boolean',
      default: false,
      description: '缺失真实密钥模块时允许使用 secrets.example.ts 试跑'
    },
    'mihomo-bin': {
      type: 'string',
      description: '指定用于生成 .mrs 的 mihomo 可执行文件路径'
    },
    'no-mrs': {
      type: 'boolean',
      default: false,
      description: '跳过 .mrs 转换，仅输出 YAML（仅限本地调试）'
    }
  },
  async run({ args }) {
    const resolved = await loadConfig({
      configFile: args.config,
      outDir: args.outDir,
      profile: args.profile,
      allowExampleSecrets: args['allow-example-secrets'],
      command: 'all'
    })
    logger.info(`已加载配置：${path.relative(process.cwd(), resolved.configFile ?? resolved.root)}`)
    await buildRules(resolved, {
      allowPartial: args['allow-partial'],
      mihomoBin: args['mihomo-bin'],
      noMrs: args['no-mrs']
    })
    await buildConfigs(resolved, {
      profile: args.profile
    })
  }
})

const secretsKeygenCommand = defineCommand({
  meta: {
    name: 'keygen',
    description: '生成 age 密钥对'
  },
  args: {
    config: sharedArgs.config,
    identity: {
      type: 'string',
      alias: 'i',
      description: '覆盖私钥输出路径'
    },
    force: {
      type: 'boolean',
      alias: 'f',
      default: false,
      description: '覆盖已存在的私钥文件'
    }
  },
  async run({ args }) {
    let identityFile = args.identity
    if (!identityFile) {
      const configPath = args.config ?? (await findDefaultConfigFile(process.cwd()))
      if (configPath) {
        const resolved = await loadConfig({ configFile: configPath, command: 'secrets' })
        identityFile = resolved.secrets.identityFile
      }
    }

    const { identityFile: generatedFile, recipient } = await keygenSecrets({
      identityFile,
      force: args.force
    })
    logger.success(`已生成 age 私钥文件：${generatedFile}`)
    logger.info(`公钥：${recipient}`)
  }
})

const secretsInitCommand = defineCommand({
  meta: {
    name: 'init',
    description: '从 secrets.example.ts 初始化本地 secrets.local.ts'
  },
  args: {
    config: sharedArgs.config,
    force: {
      type: 'boolean',
      alias: 'f',
      default: false,
      description: '覆盖已存在的 secrets.local.ts'
    }
  },
  async run({ args }) {
    const resolved = await loadConfig({
      configFile: args.config,
      command: 'secrets'
    })
    const localFile = await initSecrets(resolved, { force: args.force })
    logger.success(`已创建本地密钥文件：${path.relative(resolved.root, localFile)}`)
  }
})

const secretsLockCommand = defineCommand({
  meta: {
    name: 'lock',
    description: '使用 age 公钥将 secrets.local.ts 加密为可提交的 secrets.local.ts.age'
  },
  args: {
    config: sharedArgs.config
  },
  async run({ args }) {
    const resolved = await loadConfig({
      configFile: args.config,
      command: 'secrets'
    })
    const { encryptedFile, recipient } = await lockSecrets(resolved)
    logger.success(`已加密归档 -> ${path.relative(resolved.root, encryptedFile)}（recipient: ${recipient}）`)
  }
})

const secretsUnlockCommand = defineCommand({
  meta: {
    name: 'unlock',
    description: '使用 age 私钥将 secrets.local.ts.age 解密还原为 secrets.local.ts'
  },
  args: {
    config: sharedArgs.config,
    force: {
      type: 'boolean',
      alias: 'f',
      default: false,
      description: '覆盖已存在的 secrets.local.ts'
    }
  },
  async run({ args }) {
    const resolved = await loadConfig({
      configFile: args.config,
      command: 'secrets'
    })
    const localFile = await unlockSecrets(resolved, { force: args.force })
    logger.success(`已解密还原 -> ${path.relative(resolved.root, localFile)}`)
  }
})

const secretsStatusCommand = defineCommand({
  meta: {
    name: 'status',
    description: '查看当前密钥文件、加密归档与同步状态'
  },
  args: {
    config: sharedArgs.config
  },
  async run({ args }) {
    const resolved = await loadConfig({
      configFile: args.config,
      command: 'secrets'
    })
    const status = await getSecretsStatus(resolved)
    const rel = (p: string) => path.relative(resolved.root, p) || p
    logger.info(`本地明文模块 (${rel(status.localFile)}): ${status.localExists ? '存在' : '缺失'}`)
    logger.info(`加密归档模块 (${rel(status.encryptedFile)}): ${status.encryptedExists ? '存在' : '缺失'}`)
    logger.info(`age 私钥可用 (${status.identityFile}): ${status.identityAvailable ? '是' : '否'}`)
    if (status.recipient) {
      logger.info(`age 公钥 (recipient): ${status.recipient}`)
    }
    if (status.inSync !== undefined) {
      logger.info(`明文与密文同步状态: ${status.inSync ? '一致' : '不一致（请运行 mhc secrets lock 更新密文）'}`)
    }
  }
})

const secretsCommand = defineCommand({
  meta: {
    name: 'secrets',
    description: '管理纯 TypeScript 密钥模块与 age 加密归档'
  },
  subCommands: {
    keygen: secretsKeygenCommand,
    init: secretsInitCommand,
    lock: secretsLockCommand,
    unlock: secretsUnlockCommand,
    status: secretsStatusCommand
  }
})

const main = defineCommand({
  meta: {
    name: 'mihomo-config',
    version: pkg.version,
    description: '声明式多环境 mihomo 配置与规则集构建工具'
  },
  subCommands: {
    rules: rulesCommand,
    config: configCommand,
    all: allCommand,
    secrets: secretsCommand
  }
})

void runMain(main)
