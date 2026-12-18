import { createConsola } from 'consola'

const ICONS: Record<string, string> = {
  info: '\x1b[36mℹ\x1b[0m',
  success: '\x1b[32m✔\x1b[0m',
  warn: '\x1b[33m⚠\x1b[0m',
  error: '\x1b[31m✖\x1b[0m'
}

export const logger = createConsola({
  reporters: [
    {
      log(logObj) {
        const icon = ICONS[logObj.type]
        const msg = logObj.args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' ')
        const line = icon ? `${icon} ${msg}` : msg
        if (logObj.type === 'error') {
          console.error(line)
        } else {
          console.log(line)
        }
      }
    }
  ]
})

export function link(text: string, url: string): string {
  return `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\`
}
