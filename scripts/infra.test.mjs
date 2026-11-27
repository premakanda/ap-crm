import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createContext, Script } from 'node:vm'

const source = await readFile(new URL('./infra.mjs', import.meta.url), 'utf8')
const endpoint = 'npipe:////./pipe/dockerDesktopLinuxEngine'
const network = [{
  Driver: 'bridge',
  Options: { 'com.docker.network.bridge.host_binding_ipv4': '127.0.0.1' },
}]

function container(id, host) {
  return {
    Id: id,
    HostConfig: { PortBindings: { '8000/tcp': [{ HostIp: host }] } },
    NetworkSettings: { Ports: { '8000/tcp': [{ HostIp: host }] } },
  }
}

// Execute the real entry point against a simulated Docker/CLI boundary.
// These tests never start Docker or touch project volumes.
async function run({
  host = endpoint, env = {}, existing = [], after = [container('new', '127.0.0.1')],
  safeNetwork = true, cliStatus = 0, action = 'start',
} = {}) {
  const calls = []
  let cliCalled = false
  const process = { argv: ['node', 'infra.mjs', action], env, platform: 'win32', exitCode: 0 }
  function spawnSync(command, args) {
    calls.push({ command, args: [...args] })
    if (command === 'cmd.exe') {
      cliCalled = true
      return { status: cliStatus }
    }
    let output
    switch (args[0]) {
      case 'context':
        output = args[1] === 'show'
          ? 'desktop-linux'
          : JSON.stringify([{ Endpoints: { docker: { Host: host } } }])
        break
      case 'info': output = 'linux'; break
      case 'ps':
        output = (cliCalled ? after : existing).map(item => 'supabase_' + item.Id + '_ap-crm').join('\n')
        break
      case 'inspect': output = JSON.stringify(cliCalled ? after : existing); break
      case 'network':
        if (args[1] === 'ls') output = 'ap-crm-local'
        else output = JSON.stringify(safeNetwork ? network : [{ Driver: 'bridge', Options: {} }])
        break
      case 'stop': output = ''; break
      default: throw new Error('Unexpected Docker command ' + args.join(' '))
    }
    return { status: 0, stdout: output }
  }
  const context = createContext({ process, spawnSync, fileURLToPath, URL, console: { error() {} } })
  // Supply the two Node imports and the module URL through the test boundary.
  const executable = source
    .replace(/^\uFEFF/, '')
    .replace(/^import .+ from 'node:.+'\r?\n/gm, '')
    .replaceAll('import.meta.url', JSON.stringify(new URL('./infra.mjs', import.meta.url).href))
  new Script(executable, { filename: 'infra.mjs' }).runInContext(context)
  return { calls, cliCalled, exitCode: process.exitCode }
}

test('rejects remote Docker context before CLI and mutations', async () => {
  const result = await run({ host: 'ssh://remote' })
  assert.equal(result.exitCode, 1)
  assert.equal(result.cliCalled, false)
  assert.equal(result.calls.some(call => call.args[0] === 'network'), false)
})

test('rejects remote DOCKER_HOST override', async () => {
  const result = await run({ env: { DOCKER_HOST: 'tcp://remote:2375' } })
  assert.equal(result.exitCode, 1)
  assert.equal(result.cliCalled, false)
})

test('rejects existing unsafe containers before network changes or CLI', async () => {
  const result = await run({ existing: [container('existing', '0.0.0.0')] })
  assert.equal(result.exitCode, 1)
  assert.equal(result.cliCalled, false)
  assert.equal(result.calls.some(call => ['network', 'stop'].includes(call.args[0])), false)
})

test('rejects unsafe existing network before CLI', async () => {
  const result = await run({ safeNetwork: false })
  assert.equal(result.exitCode, 1)
  assert.equal(result.cliCalled, false)
})

test('stops only new containers when post-start bindings are unsafe', async () => {
  const existing = container('existing', '127.0.0.1')
  const result = await run({ existing: [existing], after: [existing, container('new', '0.0.0.0')] })
  assert.equal(result.exitCode, 1)
  assert.deepEqual(result.calls.filter(call => call.args[0] === 'stop').map(call => call.args), [['stop', 'new']])
  assert.equal(result.calls.some(call => call.args.includes('volume') || call.args.includes('rm')), false)
})

test('checks partial CLI failure and stops newly exposed containers', async () => {
  const result = await run({ cliStatus: 1, after: [container('new', '0.0.0.0')] })
  assert.equal(result.exitCode, 1)
  assert.deepEqual(result.calls.filter(call => call.args[0] === 'stop').map(call => call.args), [['stop', 'new']])
})

test('starts safely with local context and loopback bindings', async () => {
  const result = await run()
  assert.equal(result.exitCode, 0)
  assert.equal(result.cliCalled, true)
  assert.equal(result.calls.some(call => call.args[0] === 'stop'), false)
})
