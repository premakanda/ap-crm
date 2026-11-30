import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { manageWebhook } from './telegram-webhook.mjs'
import { tunnelArguments } from './telegram-tunnel.mjs'
import { withLiveStaffCleanup } from './telegram-live-session.mjs'

const env = {
  TELEGRAM_BOT_TOKEN: ['synthetic', 'local', 'only'].join('-'),
  TELEGRAM_WEBHOOK_SECRET: Array(4).fill('synthetic').join('-'),
  TELEGRAM_WEBHOOK_URL: 'https://synthetic-owned.ngrok-free.app/telegram-webhook',
}
function api(initial = '', username = 'aquaprema_bot') {
  let current = initial
  const calls = []
  const transport = async (url, init) => {
    const method = url.split('/').at(-1)
    const body = JSON.parse(init.body)
    calls.push({ method, body })
    let result = true
    if (method === 'getMe') result = { is_bot: true, username }
    else if (method === 'getWebhookInfo') result = { url: current, pending_update_count: 0 }
    else if (method === 'setWebhook') current = body.url
    else if (method === 'deleteWebhook') current = ''
    return Response.json({ ok: true, result })
  }
  return { transport, calls }
}
test('operator verifies bot and never replaces an unknown existing webhook without matching approval', async () => {
  const existing = 'https://unknown.example/private'
  const mock = api(existing)
  await assert.rejects(manageWebhook('configure', env, mock.transport), /different webhook/)
  await assert.rejects(manageWebhook('disable', env, mock.transport), /different webhook/)
  assert.equal(mock.calls.filter(call => ['setWebhook', 'deleteWebhook'].includes(call.method)).length, 0)
  const wrong = api('', 'wrong_bot')
  await assert.rejects(manageWebhook('configure', env, wrong.transport), /expected bot/)
  assert.equal(wrong.calls.length, 1)
  const approved = { ...env, TELEGRAM_REPLACE_WEBHOOK_SHA256: createHash('sha256').update(existing).digest('hex') }
  assert.equal((await manageWebhook('configure', approved, mock.transport)).verified, true)
})
test('operator configures and disables its webhook preserving the queue and verifies the result', async () => {
  const mock = api()
  const configured = await manageWebhook('configure', env, mock.transport)
  assert.equal(configured.webhookConfigured, true)
  const set = mock.calls.find(call => call.method === 'setWebhook')
  assert.equal(set.body.drop_pending_updates, false)
  assert.deepEqual(set.body.allowed_updates, ['message'])
  const status = await manageWebhook('status', env, mock.transport)
  assert.equal(status.matchesRequestedUrl, true)
  assert.ok(!JSON.stringify(status).includes(env.TELEGRAM_BOT_TOKEN))
  assert.ok(!JSON.stringify(status).includes(env.TELEGRAM_WEBHOOK_URL))
  assert.equal((await manageWebhook('disable', env, mock.transport)).webhookConfigured, false)
  assert.equal(mock.calls.find(call => call.method === 'deleteWebhook').body.drop_pending_updates, false)
})
test('operator blocks unsafe targets, short secrets and hides transport exceptions', async () => {
  for (const target of ['http://synthetic.ngrok-free.app/telegram-webhook', 'https://synthetic.ngrok-free.app/rest/v1', 'https://private.example/telegram-webhook', env.TELEGRAM_WEBHOOK_URL + '?secret=synthetic']) {
    const mock = api()
    await assert.rejects(manageWebhook('configure', { ...env, TELEGRAM_WEBHOOK_URL: target }, mock.transport))
    assert.equal(mock.calls.filter(call => call.method === 'setWebhook').length, 0)
  }
  await assert.rejects(manageWebhook('configure', { ...env, TELEGRAM_WEBHOOK_SECRET: 'short' }, api().transport), /fresh webhook secret/)
  await assert.rejects(manageWebhook('status', env, () => Promise.reject(new Error('synthetic-sensitive'))), error => !error.message.includes('synthetic-sensitive'))
})
test('tunnel only targets loopback proxy and disables inspection and logging', () => {
  const args = tunnelArguments('https://synthetic.ngrok-free.dev')
  assert.equal(args[1], 'http://127.0.0.1:8787')
  assert.ok(args.includes('--inspect=false'))
  assert.ok(args.includes('--log=false'))
  for (const target of ['http://synthetic.ngrok-free.app', 'https://synthetic.ngrok-free.app/path', 'https://example.com', 'https://synthetic.ngrok-free.app:443?x=1', 'https://synthetic.ngrok-free.app@private.example']) assert.throws(() => tunnelArguments(target))
})

function cleanupFixture(overrides = {}) {
  const state = { liveStaffId: 'synthetic-staff', liveStaffCreationAttempted: true }
  const calls = []
  return { state, calls, options: {
    state,
    persist: () => { calls.push('persist') },
    run: ({ captureToken }) => { captureToken('synthetic-session'); return 'done' },
    logout: () => { calls.push('logout') },
    disable: () => { calls.push('disable'); return 'disabled' },
    ...overrides,
  } }
}

test('live lifecycle attempts logout and disable independently after transport failures', async () => {
  for (const failures of [['logout'], ['disable'], ['logout', 'disable']]) {
    const f = cleanupFixture()
    f.options.logout = () => { f.calls.push('logout'); if (failures.includes('logout')) throw new Error('synthetic-sensitive-logout') }
    f.options.disable = () => { f.calls.push('disable'); if (failures.includes('disable')) return Promise.reject(new Error('synthetic-sensitive-disable')); return 'disabled' }
    await assert.rejects(withLiveStaffCleanup(f.options), error => {
      assert.ok(error instanceof AggregateError)
      assert.equal(error.errors.length, failures.length)
      assert.ok(!JSON.stringify(error.errors.map(item => item.message)).includes('synthetic-sensitive'))
      return true
    })
    assert.deepEqual(f.calls, ['logout', 'disable', 'persist'])
    assert.equal(f.state.temporaryAuthSessionRevoked, !failures.includes('logout'))
    assert.equal(f.state.liveStaffDisabled, !failures.includes('disable'))
  }
})

test('live lifecycle covers profile, magiclink and lost verify-response failures before a JWT exists', async () => {
  for (const phase of ['profile-insert', 'magiclink', 'verify-network', 'create-response-lost']) {
    const primary = new Error('Synthetic failure: ' + phase)
    const f = cleanupFixture({ run: () => { throw primary } })
    f.state.temporaryAuthSessionRevoked = true
    await assert.rejects(withLiveStaffCleanup(f.options), error => {
      assert.deepEqual(error.errors, [primary])
      return true
    })
    assert.deepEqual(f.calls, ['disable', 'persist'])
    assert.equal(f.state.authLogoutSkipped, 'no_token_received')
    assert.equal(f.state.temporaryAuthSessionRevoked, false)
    assert.equal(f.state.liveStaffDisabled, true)
  }
})

test('live lifecycle logs out a captured token even if session identity validation or send fails', async () => {
  for (const phase of ['session-user-mismatch', 'send-network', 'replay', 'state-write']) {
    const primary = new Error('Synthetic failure: ' + phase)
    const f = cleanupFixture({ run: ({ captureToken }) => { captureToken('synthetic-session'); throw primary } })
    await assert.rejects(withLiveStaffCleanup(f.options), error => error.errors[0] === primary)
    assert.deepEqual(f.calls, ['logout', 'disable', 'persist'])
  }
})

test('live lifecycle preserves operation errors when both cleanup and persistence fail', async () => {
  const primary = new Error('Synthetic operation failure')
  const f = cleanupFixture({ run: ({ captureToken }) => { captureToken('synthetic-session'); throw primary } })
  f.options.logout = () => { f.calls.push('logout'); throw new Error('synthetic-sensitive') }
  f.options.disable = () => { f.calls.push('disable'); throw new Error('synthetic-sensitive') }
  f.options.persist = () => { f.calls.push('persist'); throw new Error('synthetic-sensitive') }
  await assert.rejects(withLiveStaffCleanup(f.options), error => {
    assert.equal(error.errors[0], primary)
    assert.equal(error.errors.length, 4)
    assert.ok(error.errors.slice(1).every(item => !item.message.includes('synthetic-sensitive')))
    return true
  })
  assert.deepEqual(f.calls, ['logout', 'disable', 'persist'])
})

test('live lifecycle handles absent planned users, success and unowned seed employees', async () => {
  const absent = cleanupFixture({ run: () => {} , disable: () => 'absent' })
  await withLiveStaffCleanup(absent.options)
  assert.equal(absent.state.liveStaffAbsent, true)
  assert.equal(absent.state.liveStaffDisabled, false)
  const success = cleanupFixture()
  success.state.authLogoutSkipped = 'no_token_received'
  assert.equal(await withLiveStaffCleanup(success.options), 'done')
  assert.deepEqual(success.calls, ['logout', 'disable', 'persist'])
  assert.equal(Object.hasOwn(success.state, 'authLogoutSkipped'), false)
  const seed = cleanupFixture()
  seed.state.liveStaffCreationAttempted = false
  await withLiveStaffCleanup(seed.options)
  assert.deepEqual(seed.calls, ['logout', 'persist'])
})
