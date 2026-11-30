import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const action = process.argv[2]
const tasks = ['check', 'lint', 'fmt', 'test', 'test:integration']
if (!tasks.includes(action)) throw new Error('Unknown backend task')
const portable = path.join(root, '.tools', 'deno', process.platform === 'win32' ? 'deno.exe' : 'deno')
const deno = process.env.DENO_BIN ?? (existsSync(portable) ? portable : 'deno')
const env = { ...process.env, DENO_DIR: path.join(root, '.deno-cache') }

if (action === 'test:integration') {
  const context = spawnSync('docker', ['context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}'], {
    encoding: 'utf8',
  })
  if (context.status !== 0) throw new Error('Local Docker context is unavailable')
  const endpoint = JSON.parse(context.stdout)
  const local = value => /^npipe:\/+\.\/pipe\//.test(value) || /^unix:\/\/\//.test(value)
  if (!local(endpoint) ||
      (!env.DOCKER_CONTEXT && env.DOCKER_HOST && !local(env.DOCKER_HOST))) {
    throw new Error('Backend integration tests require a local Docker context')
  }
  const args = ['--yes', 'supabase@3.4.0', 'status', '-o', 'json']
  const status = process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'npx ' + args.join(' ')], { cwd: root, encoding: 'utf8' })
    : spawnSync('npx', args, { cwd: root, encoding: 'utf8' })
  if (status.status !== 0) throw new Error('Start the local stack before integration tests')
  let credentials
  try {
    credentials = JSON.parse(status.stdout)
  } catch {
    throw new Error('Local status response is invalid; credentials withheld')
  }
  if (!credentials.SERVICE_ROLE_KEY || !credentials.ANON_KEY) {
    throw new Error('Local test credentials are unavailable')
  }
  // Local credentials are passed in process memory, never persisted or printed.
  env.TEST_SUPABASE_URL = 'http://127.0.0.1:54321'
  env.TEST_SUPABASE_SERVICE_KEY = credentials.SERVICE_ROLE_KEY
  env.TEST_SUPABASE_ANON_KEY = credentials.ANON_KEY
}

const result = spawnSync(deno, ['task', action], {
  cwd: path.join(root, 'supabase', 'functions'),
  env,
  stdio: 'inherit',
})
if (result.error) console.error('Deno CLI is unavailable. Set DENO_BIN or install the documented version.')
process.exit(result.status ?? 1)
