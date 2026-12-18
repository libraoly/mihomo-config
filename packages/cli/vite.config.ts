import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite-plus'

const srcDir = fileURLToPath(new URL('./src', import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@': srcDir
    }
  },

  pack: {
    entry: {
      index: 'src/index.ts',
      cli: 'src/cli.ts'
    },
    format: ['esm'],
    platform: 'node',
    target: 'node26',
    dts: true,
    clean: true,
    outDir: 'dist',
    alias: {
      '@': srcDir
    }
  }
})
