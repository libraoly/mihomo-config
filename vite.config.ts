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
    ignorePatterns: ['**/dist/**', '**/output/**', '**/.tmp/**']
  },

  // Oxlint 检查配置
  lint: {
    options: {
      typeAware: true,
      typeCheck: true
    },
    ignorePatterns: ['**/dist/**', '**/output/**', '**/.tmp/**']
  }
})
