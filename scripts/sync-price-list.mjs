import { readFileSync, writeFileSync, watchFile } from 'node:fs'
import { fileURLToPath } from 'node:url'

const source = new URL('../knowledge/price-list.yaml', import.meta.url)
const target = new URL('../supabase/functions/_shared/infrastructure/price-list-data.ts', import.meta.url)
export function syncPriceList() {
  const yaml = readFileSync(source, 'utf8').replace(/^\uFEFF/, '')
  if (!/^currency: BYN\s*$/m.test(yaml)) throw new Error('Unsupported price currency')
  const services = []
  let row, aliases = false
  // Read only the supplied, flat service schema; samples and source metadata stay local.
  for (const line of yaml.split(/\r?\n/)) {
    if (line === 'sources:') break
    const code = line.match(/^- code: ([a-z0-9_]+)$/)
    if (code) { row = { code: code[1], aliases: [] }; services.push(row); aliases = false; continue }
    if (!row) continue
    if (line === '  aliases:') { aliases = true; continue }
    if (aliases && line.startsWith('  - ')) { row.aliases.push(line.slice(4)); continue }
    aliases = false
    const field = line.match(/^  (label|amount|unit|scope|status): (.*)$/)
    if (field) row[field[1]] = field[1] === 'amount' ? (field[2] === 'null' ? null : Number(field[2])) : field[2]
    else if (line.startsWith('    ') && row.scope && !line.trim().startsWith('-') && !line.includes(':')) row.scope += ' ' + line.trim()
  }
  if (!services.length || services.some(s => !s.label || !s.unit || !s.status || s.amount === undefined || (s.amount !== null && (!Number.isFinite(s.amount) || s.amount < 0)))) throw new Error('Invalid service price schema')
  const output = '// Generated from knowledge/price-list.yaml by scripts/sync-price-list.mjs. Edit YAML only.\nexport const servicePrices = ' + JSON.stringify(services, null, 2) + ' as const;\n'
  let previous
  try { previous = readFileSync(target, 'utf8') } catch { /* First packaging. */ }
  if (previous !== output) writeFileSync(target, output)
}
syncPriceList()
export function watchPriceList() { watchFile(fileURLToPath(source), { interval: 1000 }, syncPriceList) }
