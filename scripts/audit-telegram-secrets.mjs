// Read-only audit: never print matching values, snippets, diffs or Git object contents.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

function git(args, input) {
  const result = spawnSync('git', args, { input, encoding: null, maxBuffer: 128 * 1024 * 1024 })
  if (result.status !== 0) throw new Error('Git audit command failed; output withheld')
  return result.stdout
}
const pattern = /\b[0-9]{6,16}:[A-Za-z0-9_-]{30,}\b/g
const matches = bytes => [...bytes.toString('utf8').matchAll(pattern)].length
const ignoredDirectories = new Set(['.git', 'node_modules', '.deno-cache', '.npm-cache', '.tools', 'dist', 'build', 'coverage'])
const root = process.cwd()
const findings = { publishableWorkingTree: [], ignoredWorkingTree: [], index: [], gitObjects: [] }
let workingTreeFiles = 0
function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue
    const target = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) walk(target)
      continue
    }
    if (!entry.isFile() || /\.(zip|png|jpg|jpeg|webp|gif|woff2?|exe|dll|pdf)$/i.test(entry.name)) continue
    const bytes = readFileSync(target)
    workingTreeFiles++
    const count = matches(bytes)
    if (!count) continue
    const relative = path.relative(root, target).replaceAll('\\', '/')
    const check = spawnSync('git', ['check-ignore', '--quiet', '--no-index', '--', relative])
    if (![0, 1].includes(check.status)) throw new Error('Ignore classification failed')
    const category = check.status === 0 ? 'ignoredWorkingTree' : 'publishableWorkingTree'
    findings[category].push({ file: relative, matches: count })
  }
}
walk(root)

const stages = git(['ls-files', '--stage', '-z']).toString('utf8').split('\0').filter(Boolean)
const staged = stages.map(line => {
  const tab = line.indexOf('\t')
  const [mode, oid, stage] = line.slice(0, tab).split(' ')
  return { mode, oid, stage, file: line.slice(tab + 1) }
}).filter(entry => entry.mode !== '160000')
const checkedIndex = new Map()
for (const entry of staged) {
  if (!checkedIndex.has(entry.oid)) checkedIndex.set(entry.oid, matches(git(['cat-file', 'blob', entry.oid])))
  const count = checkedIndex.get(entry.oid)
  if (count) findings.index.push({ file: entry.file, stage: entry.stage, matches: count })
}

// Includes reachable and unreachable local objects, refs and reflog-retained history.
const objects = git(['cat-file', '--batch-all-objects', '--batch-check=%(objectname) %(objecttype) %(objectsize)'])
  .toString('utf8').trim().split(/\r?\n/).filter(Boolean).map(line => {
    const [oid, type, size] = line.split(' ')
    return { oid, type, size: Number(size) }
  }).filter(entry => ['blob', 'commit', 'tag'].includes(entry.type))
const batch = git(['cat-file', '--batch'], objects.map(entry => entry.oid).join('\n') + '\n')
let offset = 0
for (const entry of objects) {
  const end = batch.indexOf(10, offset)
  if (end < 0) throw new Error('Incomplete Git audit response')
  const [oid, type, length] = batch.subarray(offset, end).toString('utf8').split(' ')
  const size = Number(length)
  if (oid !== entry.oid || type !== entry.type || size !== entry.size) throw new Error('Unexpected Git audit response')
  const count = matches(batch.subarray(end + 1, end + 1 + size))
  if (count) findings.gitObjects.push({ oid, type, matches: count })
  offset = end + 1 + size + 1
}
const ignoreChecks = [
  ['.env', true], ['.env.telegram.local', true], ['.env.telegram.real.local', true],
  ['apps/web/.env.local', true], ['supabase/functions/.env.local', true],
  ['aquaprema-crm-sprint-04-review.zip', true], ['.env.example', false],
  ['supabase/migrations/20261130000300_telegram_workflows.sql', false],
].map(([file, expectedIgnored]) => {
  const result = spawnSync('git', ['check-ignore', '--quiet', '--no-index', '--', file])
  if (![0, 1].includes(result.status)) throw new Error('Ignore verification failed')
  return { file, expectedIgnored, ignored: result.status === 0, pass: (result.status === 0) === expectedIgnored }
})
console.log(JSON.stringify({
  commands: ['git ls-files --stage -z', 'git cat-file blob <index-oid>', 'git cat-file --batch-all-objects --batch-check', 'git cat-file --batch', 'git check-ignore --quiet --no-index -- <path>'],
  coverage: { workingTreeFiles, indexEntries: staged.length, localGitObjects: objects.length },
  exclusions: [...ignoredDirectories, 'ZIP and binary assets; review ZIP checked separately'],
  findings,
  ignoreChecks,
}, null, 2))
if (findings.publishableWorkingTree.length || findings.index.length || findings.gitObjects.length || ignoreChecks.some(check => !check.pass)) process.exitCode = 1
