import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { createWebhookProxy } from './telegram-proxy.mjs'

const webhookSecret = ['synthetic', 'proxy', 'secret'].join('-')
async function fixture(run, transport) {
  const calls = []
  const server = createWebhookProxy({ secret: webhookSecret, forward: transport ?? ((url, options) => {
    calls.push({ url, options })
    return Promise.resolve(Response.json({ accepted: true }))
  }) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  try { await run(base, calls) } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
}
const headers = { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': webhookSecret }

test('proxy forwards only the exact webhook route with whitelisted headers', async () => {
  await fixture(async (base, calls) => {
    const response = await fetch(base + '/telegram-webhook', { method: 'POST', headers: { ...headers, Authorization: 'Bearer synthetic', apikey: 'synthetic', Cookie: 'synthetic=true' }, body: '{"update_id":1}' })
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ok: true })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, 'http://127.0.0.1:54321/functions/v1/telegram-webhook')
    assert.deepEqual(Object.keys(calls[0].options.headers).sort(), ['Content-Type', 'X-Telegram-Bot-Api-Secret-Token'])
    assert.equal(calls[0].options.body.toString(), '{"update_id":1}')
    assert.equal(calls[0].options.redirect, 'error')
  })
})

test('proxy blocks other endpoints, aliases, query strings and non-POST methods', async () => {
  await fixture(async (base, calls) => {
    for (const path of ['/', '/rest/v1/customers', '/auth/v1/token', '/functions/v1/send-message', '/functions/v1/create-lead', '/functions/v1/telegram-webhook', '/studio', '/telegram-webhook/', '/telegram-webhook?url=http://127.0.0.1:54323', '/%74elegram-webhook', '//telegram-webhook']) {
      const response = await fetch(base + path, { method: 'POST', headers, body: '{}' })
      assert.equal(response.status, 404, path)
      await response.arrayBuffer()
    }
    for (const method of ['GET', 'PUT', 'DELETE', 'OPTIONS']) {
      const response = await fetch(base + '/telegram-webhook', { method, headers })
      assert.equal(response.status, 405)
      await response.arrayBuffer()
    }
    assert.equal(calls.length, 0)
  })
})

test('proxy rejects missing/wrong/duplicate secrets before forwarding', async () => {
  await fixture(async (base, calls) => {
    for (const value of [undefined, 'wrong', 'x'.repeat(257)]) {
      const response = await fetch(base + '/telegram-webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(value ? { 'X-Telegram-Bot-Api-Secret-Token': value } : {}) }, body: '{}' })
      assert.equal(response.status, 401)
      await response.arrayBuffer()
    }
    const status = await new Promise((resolve, reject) => {
      const request = http.request(base + '/telegram-webhook', { method: 'POST', headers: { ...headers, 'X-Telegram-Bot-Api-Secret-Token': [webhookSecret, webhookSecret] } }, response => { response.resume(); response.on('end', () => resolve(response.statusCode)) })
      request.on('error', reject)
      request.end('{}')
    })
    assert.equal(status, 401)
    assert.equal(calls.length, 0)
  })
})

test('proxy bounds both fixed-length and chunked bodies and validates JSON/media type', async () => {
  await fixture(async (base, calls) => {
    for (const [body, extra, expected] of [['{', {}, 400], ['', {}, 400], ['{}', { 'Content-Type': 'text/plain' }, 415], ['{}', { 'Content-Encoding': 'gzip' }, 415], ['x'.repeat(65537), {}, 413]]) {
      const response = await fetch(base + '/telegram-webhook', { method: 'POST', headers: { ...headers, ...extra }, body })
      assert.equal(response.status, expected)
      await response.arrayBuffer()
    }
    const status = await new Promise((resolve, reject) => {
      const request = http.request(base + '/telegram-webhook', { method: 'POST', headers }, response => { response.resume(); response.on('end', () => resolve(response.statusCode)) })
      request.on('error', reject)
      request.write('x'.repeat(40000)); request.end('y'.repeat(30000))
    })
    assert.equal(status, 413)
    assert.equal(calls.length, 0)
  })
})

test('proxy hides upstream errors and never retries uncertain calls', async () => {
  let calls = 0
  await fixture(async base => {
    const response = await fetch(base + '/telegram-webhook', { method: 'POST', headers, body: '{}' })
    assert.equal(response.status, 502)
    assert.ok(!(await response.text()).includes('synthetic-sensitive'))
  }, () => { calls++; return Promise.reject(new Error('synthetic-sensitive')) })
  assert.equal(calls, 1)
  await fixture(async base => {
    const response = await fetch(base + '/telegram-webhook', { method: 'POST', headers, body: '{}' })
    assert.equal(response.status, 409)
    assert.ok(!(await response.text()).includes('synthetic-sensitive'))
  }, () => Promise.resolve(new Response('synthetic-sensitive', { status: 409 })))
})
