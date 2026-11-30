// Explicit operator-only live check. Never part of automated test discovery.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { withLiveStaffCleanup } from './telegram-live-session.mjs'

const stateFile = '.browser-preview/sprint04-1/live-state.json'
const localUrl = 'http://127.0.0.1:54321'
const integrationKey = 'aquaprema-telegram-live-test'
const action = process.argv[2]
let stage = 'preflight'
let httpStatus
try {
  if (!['observe', 'repeat', 'reply'].includes(action)) throw new Error('Choose observe/repeat/reply for the owner-approved live session')
  if (process.env.TELEGRAM_INTEGRATION_KEY !== integrationKey) throw new Error('Only the dedicated live-test connection is allowed')
  const state = JSON.parse(readFileSync(stateFile, 'utf8'))
  if (!/^APCRM-LIVE-[a-f0-9]{12}$/.test(state.inboundText) || !/^APCRM-REPLY-[a-f0-9]{12}$/.test(state.replyText) || !/^[a-f0-9-]{36}$/.test(state.requestId)) throw new Error('Invalid live-session state')
  const execute = args => {
    const result = spawnSync('docker', args, { encoding: 'utf8' })
    if (result.status !== 0) throw new Error('Local Docker preflight failed; details withheld')
    return result.stdout
  }
  const endpoint = JSON.parse(execute(['context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}']))
  const isLocal = value => /^npipe:\/+\.\/pipe\//.test(value) || /^unix:\/\/\//.test(value)
  if (!isLocal(endpoint) || (!process.env.DOCKER_CONTEXT && process.env.DOCKER_HOST && !isLocal(process.env.DOCKER_HOST))) throw new Error('Only local Docker is allowed')
  const settings = Object.fromEntries(JSON.parse(execute(['inspect', '--format', '{{json .Config.Env}}', 'supabase_edge_runtime_ap-crm'])).map(value => {
    const index = value.indexOf('='); return [value.slice(0, index), value.slice(index + 1)]
  }))
  for (const name of ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET', 'TELEGRAM_INTEGRATION_KEY']) if (settings[name] !== process.env[name]) throw new Error('Edge Runtime does not match the live-test environment')
  const status = spawnSync('cmd.exe', ['/d', '/s', '/c', 'npx --offline --cache .npm-cache --yes supabase@3.4.0 status -o json'], { encoding: 'utf8' })
  if (status.status !== 0) throw new Error('Cannot obtain local test credentials')
  const credentials = JSON.parse(status.stdout)
  if (!credentials.SERVICE_ROLE_KEY || !credentials.ANON_KEY) throw new Error('Missing local credentials')
  const local = async (path, { method = 'GET', body, jwt, publicKey = false } = {}) => {
    const response = await fetch(localUrl + path, {
      method,
      headers: { apikey: publicKey ? credentials.ANON_KEY : credentials.SERVICE_ROLE_KEY, Authorization: 'Bearer ' + (jwt ?? credentials.SERVICE_ROLE_KEY), 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20000), redirect: 'error',
    })
    if (!response.ok) { httpStatus = response.status; throw new Error('Local operation failed; details withheld') }
    const text = await response.text()
    return text ? JSON.parse(text) : null
  }
  const rows = (table, filters, select = '*') => {
    const query = new URLSearchParams({ select, ...filters, limit: '100' })
    return local('/rest/v1/' + table + '?' + query)
  }
  const conversations = await rows('conversations', { integration_key: 'eq.' + integrationKey }, 'id,customer_id,external_chat_id')
  if (!conversations.length) { console.log(JSON.stringify({ found: false, stage: 'waiting_for_owner_message' })); process.exit(2) }
  if (conversations.length >= 100) throw new Error('Unexpected live-test namespace size')
  const incoming = await rows('messages', {
    conversation_id: 'in.(' + conversations.map(row => row.id).join(',') + ')',
    direction: 'eq.INBOUND', content: 'eq.' + state.inboundText, created_at: 'gte.' + state.startedAt,
  }, 'id,conversation_id,external_message_id')
  if (!incoming.length) { console.log(JSON.stringify({ found: false, stage: 'waiting_for_owner_message' })); process.exit(2) }
  if (incoming.length !== 1) throw new Error('Expected one unique owner test message')
  const message = incoming[0]
  const conversation = conversations.find(row => row.id === message.conversation_id)
  const fingerprintInput = [conversation.external_chat_id, conversation.external_chat_id, message.external_message_id, state.inboundText]
  const normalized = '[' + fingerprintInput.map(value => JSON.stringify(value)).join(', ') + ']'
  const fingerprint = createHash('sha256').update(normalized).digest('hex')
  const events = await rows('webhook_events', { integration_key: 'eq.' + integrationKey, payload_fingerprint: 'eq.' + fingerprint, status: 'eq.PROCESSED' }, 'id,external_event_id')
  if (events.length !== 1) throw new Error('Expected one processed event for the exact owner test message')
  const leads = await rows('leads', { customer_id: 'eq.' + conversation.customer_id }, 'id')
  if (leads.length) throw new Error('Unexpected automatic lead for live-test customer')
  state.inboundVerified = true
  state.received = { conversationId: conversation.id, messageId: message.id, eventId: events[0].id }
  writeFileSync(stateFile, JSON.stringify(state, null, 2))
  if (action === 'observe') console.log(JSON.stringify({ found: true, inboundMessages: 1, processedEvents: 1, customerAndConversationVerified: true, automaticLeads: 0 }))
  if (action === 'repeat') {
    const target = new URL(process.env.TELEGRAM_WEBHOOK_URL)
    if (target.protocol !== 'https:' || target.pathname !== '/telegram-webhook' || !/^[a-z0-9-]+\.ngrok-free\.(app|dev)$/.test(target.hostname)) throw new Error('Invalid live proxy URL')
    const response = await fetch(target.href, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': process.env.TELEGRAM_WEBHOOK_SECRET, 'ngrok-skip-browser-warning': '1' },
      body: JSON.stringify({ update_id: Number(events[0].external_event_id), message: { message_id: Number(message.external_message_id), chat: { id: Number(conversation.external_chat_id), type: 'private' }, from: { id: Number(conversation.external_chat_id), is_bot: false }, text: state.inboundText } }),
      signal: AbortSignal.timeout(20000), redirect: 'error',
    })
    const result = await response.json()
    if (response.status !== 200 || result.ok !== true) throw new Error('Repeat delivery was not accepted')
    const after = await rows('messages', { conversation_id: 'eq.' + conversation.id, external_message_id: 'eq.' + message.external_message_id }, 'id')
    if (after.length !== 1 || after[0].id !== message.id) throw new Error('Duplicate delivery changed message identity')
    state.repeatVerified = true
    writeFileSync(stateFile, JSON.stringify(state, null, 2))
    console.log(JSON.stringify({ repeatDeliveryAccepted: true, inboundMessageCount: 1, identityPreserved: true }))
  }
  if (action === 'reply') {
    const result = await withLiveStaffCleanup({
      state,
      persist: () => writeFileSync(stateFile, JSON.stringify(state, null, 2)),
      run: async ({ captureToken }) => {
        stage = 'load_existing_synthetic_staff'
        let staffId = '10000000-0000-0000-0000-000000000001'
        let rawUser
        try { rawUser = await local('/auth/v1/admin/users/' + staffId) } catch {
          if (httpStatus !== 404) throw new Error('Cannot load synthetic staff')
          httpStatus = undefined
          // Seed identities are RLS fixtures. Use the supported Auth API for a live session.
          state.liveStaffId ??= crypto.randomUUID()
          staffId = state.liveStaffId
          writeFileSync(stateFile, JSON.stringify(state, null, 2))
          try { rawUser = await local('/auth/v1/admin/users/' + staffId) } catch {
            if (httpStatus !== 404) throw new Error('Cannot preflight live test employee')
            httpStatus = undefined
            state.liveStaffCreationAttempted = true
            writeFileSync(stateFile, JSON.stringify(state, null, 2))
            rawUser = await local('/auth/v1/admin/users', { method: 'POST', body: { id: staffId, email: staffId + '@live-test.invalid', email_confirm: true } })
          }
          const ownedUser = rawUser.user ?? rawUser
          if (ownedUser.id !== staffId || ownedUser.email !== staffId + '@live-test.invalid') throw new Error('Unexpected live test employee')
          state.liveStaffCreated = true
          const existing = await rows('profiles', { id: 'eq.' + staffId }, 'id,role,display_name')
          if (!existing.length) await local('/rest/v1/profiles', { method: 'POST', body: { id: staffId, role: 'MANAGER', display_name: 'Synthetic Live Test' } })
          else if (existing[0].role !== 'MANAGER' || existing[0].display_name !== 'Synthetic Live Test') throw new Error('Profile identity conflict')
          writeFileSync(stateFile, JSON.stringify(state, null, 2))
        }
        const profile = await rows('profiles', { id: 'eq.' + staffId }, 'id,role')
        const user = rawUser.user ?? rawUser
        if (!['ADMIN', 'MANAGER'].includes(profile[0]?.role) || user.id !== staffId || !user.email?.endsWith('.invalid')) throw new Error('Only the existing synthetic seed employee is allowed')
        // generate_link returns a hash without sending email. No password changes.
        stage = 'generate_local_magiclink'
        const link = await local('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email: user.email } })
        const tokenHash = link.hashed_token ?? link.properties?.hashed_token
        if (!tokenHash) throw new Error('Cannot create a temporary local employee session')
        stage = 'verify_local_employee_session'
        const session = await local('/auth/v1/verify', { method: 'POST', publicKey: true, body: { type: 'magiclink', token_hash: tokenHash } })
        captureToken(session?.access_token)
        if (!session.access_token || session.user?.id !== staffId) throw new Error('Unexpected temporary Auth session')
        const input = { requestId: state.requestId, conversationId: conversation.id, content: state.replyText }
        stage = 'send_reserved_reply'
        const reply = await local('/functions/v1/send-message', { method: 'POST', jwt: session.access_token, publicKey: true, body: input })
        state.replyStatus = reply.data?.deliveryStatus
        writeFileSync(stateFile, JSON.stringify(state, null, 2))
        if (state.replyStatus !== 'SENT' || !reply.data?.externalMessageId) throw new Error('Delivery not confirmed; retain the same requestId and inspect the phone before any action')
        stage = 'verify_outgoing_replay'
        const repeated = await local('/functions/v1/send-message', { method: 'POST', jwt: session.access_token, publicKey: true, body: input })
        if (repeated.data?.messageId !== reply.data.messageId || repeated.data?.deliveryStatus !== 'SENT') throw new Error('Outgoing request replay changed identity')
        const stored = await rows('messages', { id: 'eq.' + state.requestId }, 'delivery_status,external_message_id')
        if (stored.length !== 1 || stored[0].delivery_status !== 'SENT' || !stored[0].external_message_id) throw new Error('Reply was not stored as SENT')
        const denied = await fetch(localUrl + '/functions/v1/send-message', { method: 'POST', headers: { apikey: credentials.ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: AbortSignal.timeout(10000) })
        await denied.arrayBuffer()
        if (denied.status !== 401) throw new Error('Unauthorized local send was not rejected')
        state.replyVerified = true
        state.unauthorizedStatus = denied.status
        writeFileSync(stateFile, JSON.stringify(state, null, 2))
        return { replyStored: 'SENT', externalMessageIdPresent: true, outgoingReplayIdentityPreserved: true, unauthorizedStatus: denied.status, replyText: state.replyText }
      },
      logout: async token => {
        stage = 'revoke_temporary_auth_session'
        const response = await fetch(localUrl + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: credentials.ANON_KEY, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) })
        await response.arrayBuffer()
        if (!response.ok) throw new Error('Temporary local session revocation failed')
      },
      disable: async id => {
        stage = 'disable_owned_test_employee'
        if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid owned test employee ID')
        let record
        try { record = await local('/auth/v1/admin/users/' + id) } catch {
          if (httpStatus !== 404) throw new Error('Cannot verify owned test employee')
          httpStatus = undefined
          return 'absent'
        }
        const owned = record.user ?? record
        if (owned.id !== id || owned.email !== id + '@live-test.invalid') throw new Error('Test employee ownership mismatch')
        state.liveStaffCreated = true
        const disabled = await local('/auth/v1/admin/users/' + id, { method: 'PUT', body: { ban_duration: '876000h' } })
        if (!(Date.parse((disabled.user ?? disabled).banned_until) > Date.now())) throw new Error('Test employee disable was not confirmed')
        return 'disabled'
      },
    })
    console.log(JSON.stringify(result))
  }
} catch {
  console.error(JSON.stringify({ error: 'live_check_failed', stage, httpStatus, detailsWithheld: true, retainOriginalRequestId: true }))
  process.exitCode = 1
}
