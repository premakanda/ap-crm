import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const filter = process.argv.slice(2)
if (filter.length && (filter.length !== 2 || filter[0] !== '--filter')) throw new Error('Only --filter <name> is supported')
const context = spawnSync('docker', ['context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}'], { encoding: 'utf8' })
const localSocket = value => /^npipe:\/+\.\/pipe\//.test(value) || /^unix:\/\//.test(value)
if (context.status !== 0 || !localSocket(JSON.parse(context.stdout)) ||
  (!process.env.DOCKER_CONTEXT && process.env.DOCKER_HOST && !localSocket(process.env.DOCKER_HOST))) {
  throw new Error('Only a local Docker context is permitted')
}
const args = ['--yes', 'supabase@3.4.0', 'status', '-o', 'json']
const status = process.platform === 'win32'
  ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'npx.cmd ' + args.join(' ')], { cwd: root, encoding: 'utf8' })
  : spawnSync('npx', args, { cwd: root, encoding: 'utf8' })
if (status.status !== 0) throw new Error('Local Supabase status unavailable; credentials withheld')
let local
try { local = JSON.parse(status.stdout) } catch { throw new Error('Local status invalid; credentials withheld') }
if (local.API_URL !== 'http://127.0.0.1:54321' || !local.SERVICE_ROLE_KEY || !local.ANON_KEY) {
  throw new Error('Expected local Supabase API and test credentials')
}
const account = Object.fromEntries(readFileSync(path.join(root, '.env.crm.local'), 'utf8')
  .replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line && !line.startsWith('#')).map(line => {
    const i = line.indexOf('='); return [line.slice(0, i), line.slice(i + 1)]
  }))
if (!account.CRM_LOCAL_EMAIL?.endsWith('.invalid') || !account.CRM_LOCAL_PASSWORD) {
  throw new Error('Only a configured synthetic local employee is permitted')
}
const env = { ...process.env, DENO_DIR: path.join(root, '.deno-cache'), TEST_SUPABASE_URL: local.API_URL,
  TEST_SUPABASE_SERVICE_KEY: local.SERVICE_ROLE_KEY, TEST_SUPABASE_ANON_KEY: local.ANON_KEY,
  TEST_STAFF_EMAIL: account.CRM_LOCAL_EMAIL, TEST_STAFF_PASSWORD: account.CRM_LOCAL_PASSWORD }
for (const name of Object.keys(env)) if (/^(TEST_)?TELEGRAM_/.test(name)) delete env[name]
const portable = path.join(root, '.tools', 'deno', process.platform === 'win32' ? 'deno.exe' : 'deno')
const deno = process.env.DENO_BIN ?? (existsSync(portable) ? portable : 'deno')
const test = spawnSync(deno, ['test', '--allow-env', '--allow-net=127.0.0.1:54321', 'tests/web-chat.test.ts', ...filter], {
  cwd: path.join(root, 'supabase', 'functions'), env, stdio: 'inherit',
})
if (test.error) throw new Error('Deno CLI unavailable; set DENO_BIN')
process.exit(test.status ?? 1)
