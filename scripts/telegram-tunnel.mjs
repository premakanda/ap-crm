import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const config = path.join(root, 'config/ngrok-telegram.yml')
const portable = path.join(root, '.tools/ngrok', process.platform === 'win32' ? 'ngrok.exe' : 'ngrok')
export function tunnelArguments(publicUrl) {
  const target = new URL(publicUrl)
  if (target.protocol !== 'https:' || target.username || target.password || target.port || target.search || target.hash || target.pathname !== '/' || !/^[a-z0-9-]+\.ngrok-free\.(?:app|dev)$/.test(target.hostname)) {
    throw new Error('Use only the free dev-domain HTTPS origin assigned by ngrok')
  }
  return ['http', 'http://127.0.0.1:8787', '--url', target.origin, '--config', config, '--inspect=false', '--log=false']
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    if (!process.env.NGROK_AUTHTOKEN || !process.env.NGROK_URL) throw new Error('Provide NGROK_AUTHTOKEN and NGROK_URL in the ignored local environment')
    if (process.env.NGROK_PRIVACY_CONFIRMED !== '1') throw new Error('Confirm account Full capture is OFF and log exports are disabled: NGROK_PRIVACY_CONFIRMED=1')
    const args = tunnelArguments(process.env.NGROK_URL)
    try {
      const response = await fetch('http://127.0.0.1:8787/telegram-webhook', { signal: AbortSignal.timeout(2000), redirect: 'error' })
      if (response.status !== 405 || (await response.json()).error !== 'method_not_allowed') throw new Error()
      const blocked = await fetch('http://127.0.0.1:8787/rest/v1', { signal: AbortSignal.timeout(2000), redirect: 'error' })
      if (blocked.status !== 404 || (await blocked.json()).error !== 'route_not_allowed') throw new Error()
    } catch { throw new Error('Start the verified webhook-only proxy on loopback 8787 before ngrok') }
    const settings = readFileSync(config, 'utf8')
    for (const setting of ['web_addr: false', 'inspect_db_size: -1', 'log: false', 'console_ui: false', 'remote_management: false']) {
      if (!settings.includes(setting)) throw new Error('Privacy configuration is incomplete')
    }
    if (!existsSync(portable)) throw new Error('Install the verified portable ngrok in .tools/ngrok first')
    const check = spawnSync(portable, ['config', 'check', '--config', config], { encoding: 'utf8' })
    if (check.status !== 0) throw new Error('ngrok rejected its privacy configuration; details withheld')
    // Only pass ngrok authentication, never the Telegram credentials from the shell.
    const env = { ...process.env }
    for (const name of Object.keys(env)) if (name.startsWith('TELEGRAM_') || name.startsWith('TEST_')) delete env[name]
    const child = spawn(portable, args, { cwd: root, env, stdio: ['ignore', 'ignore', 'pipe'] })
    // Do not print or persist raw agent messages; they may include request details.
    child.stderr.on('data', () => {})
    child.on('error', () => { console.error('ngrok could not start; raw output withheld'); process.exitCode = 1 })
    child.on('exit', code => {
      if (code) console.error('ngrok stopped with an error; check authorization privately')
      process.exitCode = code ?? 1
    })
    child.on('spawn', () => console.log('ngrok launched toward webhook-only proxy; origin ' + new URL(process.env.NGROK_URL).origin + '; inspection/logging disabled. Verify public connectivity separately.'))
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
  } catch (error) {
    console.error(error instanceof Error && error.name !== 'TypeError' ? error.message : 'Invalid ngrok configuration; details withheld')
    process.exitCode = 1
  }
}
