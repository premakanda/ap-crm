import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { watchPriceList } from './sync-price-list.mjs'

watchPriceList()

const root = fileURLToPath(new URL('../', import.meta.url))
const settings = Object.fromEntries(readFileSync(path.join(root, '.env.crm-live.local'), 'utf8')
  .replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line && !line.startsWith('#')).map(line => {
    const i = line.indexOf('='); return [line.slice(0, i), line.slice(i + 1)]
  }))
const key = settings.WEBSITE_LOCAL_INTEGRATION_KEY
if (!key || !/^[A-Za-z0-9_-]{1,64}$/.test(key)) throw new Error('Existing local website integration key is required')
const args = ['--yes', 'supabase@3.4.0', 'status', '-o', 'json']
const status = process.platform === 'win32'
  ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'npx.cmd ' + args.join(' ')], { cwd: root, encoding: 'utf8' })
  : spawnSync('npx', args, { cwd: root, encoding: 'utf8' })
if (status.status !== 0) throw new Error('Local Supabase status unavailable; credentials withheld')
let local
try { local = JSON.parse(status.stdout) } catch { throw new Error('Local status invalid; credentials withheld') }
if (local.API_URL !== 'http://127.0.0.1:54321' || !local.SERVICE_ROLE_KEY || !local.ANON_KEY) throw new Error('Expected local API credentials')
const child = spawn(path.join(root, '.tools', 'deno', process.platform === 'win32' ? 'deno.exe' : 'deno'), [
  'run', '--config=deno.json', '--watch', '--no-lock', '--cached-only', '--node-modules-dir=none', '--allow-env',
  '--allow-net=127.0.0.1:54325,127.0.0.1:54321,api.telegram.org:443,openrouter.ai:443,api.groq.com:443', '../../scripts/website-api-local.ts',
], { cwd: path.join(root, 'supabase', 'functions'), stdio: 'inherit', env: { ...process.env, ...settings,
  APP_ENV: 'development', DENO_DIR: path.join(root, '.deno-cache'), WEBSITE_INTEGRATION_KEY: key,
  SUPABASE_URL: local.API_URL, SUPABASE_SERVICE_ROLE_KEY: local.SERVICE_ROLE_KEY, SUPABASE_ANON_KEY: local.ANON_KEY,
} })
child.on('error', () => { console.error('Local website API could not start; details withheld'); process.exitCode = 1 })
child.on('exit', code => { process.exitCode = code ?? 1 })
