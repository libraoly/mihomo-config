import { defineConfig } from 'vite-plus'

export default defineConfig({
  // Oxfmt 格式化配置
  fmt: {
    printWidth: 120,
    tabWidth: 2,
    useTabs: false,
    singleQuote: true,
    semi: false,
    trailingComma: 'none',
    ignorePatterns: ['**/dist/**', '**/output/**']
  },

  // Oxlint 检查配置
  lint: {
    options: {
      typeAware: true,
      typeCheck: true
    },
    ignorePatterns: ['**/dist/**', '**/output/**']
  },

  // Vite Task 任务编排
  run: {
    tasks: {
      pack: {
        command: 'pnpm --filter @mihomo-config/cli pack:cli'
      },
      test: {
        command: 'pnpm --filter @mihomo-config/cli test'
      },
      'build:rules': {
        command: 'pnpm --filter @mihomo-config/config build:rules',
        dependsOn: ['pack'],
        cache: false
      },
      'build:config': {
        command: 'pnpm --filter @mihomo-config/config build:config',
        dependsOn: ['pack'],
        cache: false
      }
    }
  }
})
