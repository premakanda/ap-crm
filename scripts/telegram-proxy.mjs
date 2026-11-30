import http from 'node:http'
import { createHash, timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const route = '/telegram-webhook'
const upstream = 'http://127.0.0.1:54321/functions/v1/telegram-webhook'
const validSecret = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(value)

export function createWebhookProxy({ secret, forward = fetch }) {
  if (!validSecret(secret)) throw new Error('Proxy webhook configuration is incomplete')
  const expected = createHash('sha256').update(secret).digest()
  const server = http.createServer({ maxHeaderSize: 8192 }, async (request, response) => {
    const reply = (status, code) => {
      if (response.destroyed || response.writableEnded) return
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Connection: 'close' })
      response.end(JSON.stringify({ ok: status >= 200 && status < 300, ...(code ? { error: code } : {}) }))
    }
    try {
      // Raw exact match: no query, encoded alias, absolute-form URL or alternate endpoint.
      if (request.url !== route) return reply(404, 'route_not_allowed')
      if (request.method !== 'POST') return reply(405, 'method_not_allowed')
      const supplied = request.headers['x-telegram-bot-api-secret-token']
      const headerCount = request.rawHeaders.filter((value, index) => index % 2 === 0 && value.toLowerCase() === 'x-telegram-bot-api-secret-token').length
      if (headerCount !== 1 || !validSecret(supplied) || !timingSafeEqual(expected, createHash('sha256').update(supplied).digest())) return reply(401, 'invalid_webhook_credentials')
      if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply(415, 'json_required')
      if (request.headers['content-encoding'] && request.headers['content-encoding'] !== 'identity') return reply(415, 'encoding_not_supported')
      if (request.headers['content-length'] && Number(request.headers['content-length']) > 65536) return reply(413, 'body_too_large')
      const chunks = []
      let size = 0
      for await (const chunk of request) {
        size += chunk.length
        if (size > 65536) return reply(413, 'body_too_large')
        chunks.push(chunk)
      }
      if (!size) return reply(400, 'json_required')
      const body = Buffer.concat(chunks)
      try { JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) } catch { return reply(400, 'invalid_json') }
      // Never forward Authorization, apikey, cookies, query strings or caller-supplied URLs.
      const result = await forward(upstream, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': supplied },
        body, redirect: 'error', signal: AbortSignal.timeout(10000),
      })
      await result.body?.cancel()
      // Don't reflect upstream error details or credentials into public responses.
      const status = result.status >= 200 && result.status < 300 ? 200 : result.status >= 400 && result.status <= 599 ? result.status : 502
      return reply(status, status === 200 ? undefined : 'webhook_processing_failed')
    } catch { return reply(502, 'webhook_unavailable') }
  })
  server.headersTimeout = 5000
  server.requestTimeout = 10000
  server.keepAliveTimeout = 1000
  server.on('clientError', (_error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const server = createWebhookProxy({ secret: process.env.TELEGRAM_WEBHOOK_SECRET })
    server.on('error', () => { console.error('Webhook proxy could not start; details withheld'); process.exitCode = 1 })
    server.listen(8787, '127.0.0.1', () => console.log('Webhook-only proxy listening on 127.0.0.1:8787; request logging disabled'))
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
      server.close()
      server.closeAllConnections()
    })
  } catch { console.error('Webhook proxy configuration is invalid; details withheld'); process.exitCode = 1 }
}
