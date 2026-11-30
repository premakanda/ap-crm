// Operator tool: secrets stay in memory. No external calls when imported by tests.
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const fingerprint = value => createHash('sha256').update(value).digest('hex')
export async function manageWebhook(action, env, transport = fetch) {
  const botToken = env.TELEGRAM_BOT_TOKEN
  if (!['status', 'configure', 'disable'].includes(action) || !botToken) throw new Error('Provide Telegram configuration and action status/configure/disable')
  const call = async (method, body = {}) => {
    try {
      const response = await transport(`https://api.telegram.org/bot${botToken}/${method}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(10000), redirect: 'error',
      })
      const result = await response.json()
      if (!response.ok || result.ok !== true) throw new Error()
      return result.result
    } catch { throw new Error('Telegram operation failed; credentials and response withheld. Check status before retrying.') }
  }
  const bot = await call('getMe')
  if (bot.username?.toLowerCase() !== 'aquaprema_bot' || bot.is_bot !== true) throw new Error('Token does not identify the expected bot; no webhook changes made')
  const current = await call('getWebhookInfo')
  if (typeof current.url !== 'string') throw new Error('Invalid webhook status; no changes made')
  let target
  if (env.TELEGRAM_WEBHOOK_URL) {
    try { target = new URL(env.TELEGRAM_WEBHOOK_URL) } catch { throw new Error('Invalid webhook URL; details withheld') }
    if (target.protocol !== 'https:' || target.username || target.password || target.search || target.hash || target.pathname !== '/telegram-webhook' || target.port || !/^[a-z0-9-]+\.ngrok-free\.(?:app|dev)$/.test(target.hostname)) throw new Error('Use only the free ngrok dev-domain and exact /telegram-webhook path')
  }
  if (action === 'status') return {
    botVerified: true,
    webhookConfigured: Boolean(current.url),
    matchesRequestedUrl: Boolean(target && current.url === target.href),
    existingWebhookFingerprint: current.url ? fingerprint(current.url) : null,
    pendingUpdateCount: current.pending_update_count,
    hasDeliveryError: Boolean(current.last_error_date),
    allowedUpdates: current.allowed_updates,
  }
  if (!target) throw new Error('Provide the approved webhook-only HTTPS URL')
  if (current.url && current.url !== target.href && env.TELEGRAM_REPLACE_WEBHOOK_SHA256 !== fingerprint(current.url)) {
    throw new Error('A different webhook already exists. No changes made; obtain owner approval for its fingerprint first.')
  }
  if (action === 'configure') {
    if (!/^[A-Za-z0-9_-]{32,256}$/.test(env.TELEGRAM_WEBHOOK_SECRET ?? '')) throw new Error('Use a fresh webhook secret of 32–256 permitted characters')
    await call('setWebhook', { url: target.href, secret_token: env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ['message'], drop_pending_updates: false })
  } else if (current.url) {
    await call('deleteWebhook', { drop_pending_updates: false })
  }
  const after = await call('getWebhookInfo')
  const expected = action === 'configure' ? target.href : ''
  if (after.url !== expected) throw new Error('Webhook state not confirmed; check status privately before proceeding')
  return { botVerified: true, webhookConfigured: Boolean(after.url), matchesRequestedUrl: after.url === target.href, pendingUpdateCount: after.pending_update_count, verified: true }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === 'configure' && process.argv[3] !== '--approved-tunnel') throw new Error('Configure requires an approved HTTPS webhook-only tunnel and --approved-tunnel')
    console.log(JSON.stringify(await manageWebhook(process.argv[2], process.env)))
  } catch (error) {
    console.error(error instanceof Error && !['TypeError', 'SyntaxError'].includes(error.name) ? error.message : 'Invalid operator configuration; details withheld')
    process.exitCode = 1
  }
}
