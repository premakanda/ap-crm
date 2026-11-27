import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const network = 'ap-crm-local'
const bindingOption = 'com.docker.network.bridge.host_binding_ipv4'
const action = process.argv[2]

function docker(args) {
  const result = spawnSync('docker', args, { cwd: root, encoding: 'utf8' })
  if (result.status !== 0) throw new Error('Docker command failed. Check the local Engine and context.')
  return result.stdout.trim()
}

function containers() {
  const listing = docker(['ps', '-a', '--filter', 'name=_ap-crm', '--format', '{{.Names}}'])
  const names = listing.split(/\r?\n/).filter(name =>
    name.startsWith('supabase_') && name.endsWith('_ap-crm'))
  return names.length === 0 ? [] : JSON.parse(docker(['inspect', ...names]))
}

function isLoopback(container) {
  if (container.HostConfig?.NetworkMode === 'host') return false
  // HostConfig also covers stopped containers whose runtime bindings are absent.
  const configured = Object.values(container.HostConfig?.PortBindings ?? {}).flat().filter(Boolean)
  const effective = Object.values(container.NetworkSettings?.Ports ?? {}).flat().filter(Boolean)
  if (configured.some(binding => binding.HostIp && binding.HostIp !== '127.0.0.1')) return false
  if (effective.some(binding => binding.HostIp !== '127.0.0.1')) return false
  if (configured.some(binding => !binding.HostIp)) {
    const mode = container.HostConfig?.NetworkMode
    const [configuration] = JSON.parse(docker(['network', 'inspect', mode]))
    if (configuration.Options?.[bindingOption] !== '127.0.0.1') return false
  }
  return true
}

function verifyContext() {
  const context = docker(['context', 'show'])
  const [configuration] = JSON.parse(docker(['context', 'inspect', context]))
  const endpoint = configuration.Endpoints?.docker?.Host ?? ''
  const localEndpoint = value =>
    /^npipe:\/+\.\/pipe\//.test(value) || /^unix:\/\/\//.test(value)
  const effectiveEndpoint = process.env.DOCKER_CONTEXT
    ? endpoint
    : process.env.DOCKER_HOST ?? endpoint
  if (!localEndpoint(endpoint) || !localEndpoint(effectiveEndpoint)) {
    throw new Error('Select a local Docker context using a named pipe or Unix socket. Remote, TCP and SSH endpoints are refused.')
  }
  if (docker(['info', '--format', '{{.OSType}}']) !== 'linux') {
    throw new Error('Start the local Docker Engine with Linux containers.')
  }
}

function prepareNetwork() {
  const names = docker(['network', 'ls', '--format', '{{.Name}}']).split(/\r?\n/)
  if (!names.includes(network)) {
    docker(['network', 'create', '--driver', 'bridge',
      '--opt', bindingOption + '=127.0.0.1', network])
  }
  const [configuration] = JSON.parse(docker(['network', 'inspect', network]))
  if (configuration.Driver !== 'bridge' ||
      configuration.Options?.[bindingOption] !== '127.0.0.1') {
    throw new Error('ap-crm-local must be a bridge network bound to 127.0.0.1. Review it before starting.')
  }
}

function runCli() {
  // These shell arguments are fixed values, never user-supplied shell text.
  const args = ['--yes', 'supabase@3.4.0', action]
  if (action === 'start') args.push('--network-id', network)
  return process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'npx ' + args.join(' ')], { cwd: root, stdio: 'inherit' })
    : spawnSync('npx', args, { cwd: root, stdio: 'inherit' })
}

let before = new Set()
let started = false
try {
  if (!['start', 'stop', 'status'].includes(action)) throw new Error('Use start, stop or status.')
  verifyContext()
  if (action === 'start') {
    const existing = containers()
    if (!existing.every(isLoopback)) {
      throw new Error('Existing ap-crm containers have unsafe port bindings. Start aborted before any changes. Review the project containers and use infra:stop only after checking their ownership.')
    }
    before = new Set(existing.map(container => container.Id))
    prepareNetwork()
    started = true
  }

  const result = runCli()
  // Validate even when CLI reports failure, because it may have created containers.
  if (action === 'start') {
    const current = containers()
    if (current.length === 0 || !current.every(isLoopback)) {
      throw new Error('Local container binding verification failed.')
    }
  }
  if (result.error) throw new Error('Could not launch Supabase CLI. Check Node.js and npm.')
  process.exitCode = result.status ?? 1
} catch (error) {
  if (started) {
    try {
      // Stop only containers created by this invocation. Retain containers and volumes.
      const created = containers().filter(container => !before.has(container.Id))
      if (created.length > 0) docker(['stop', ...created.map(container => container.Id)])
    } catch {
      console.error('Cleanup could not be confirmed. Inspect only the ap-crm project containers locally.')
    }
  }
  console.error(error instanceof Error ? error.message : 'Infrastructure operation failed.')
  process.exitCode = 1
}
