import { spawnSync } from 'node:child_process'
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'

const container = 'supabase_db_ap-crm'
const resultsDirectory = '.browser-preview/sprint02'
const results = []
let expectedSchema
const args = process.argv.slice(2)
if (args.some(argument => argument !== '--cleanup')) {
  throw new Error('Supported option: --cleanup. Default: retain all test databases.')
}
const cleanup = args.includes('--cleanup')
const createdDatabases = new Map()

function command(args, input) {
  const result = spawnSync('docker', args, {
    input,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.status !== 0) {
    throw new Error((result.stderr ?? '') + '\n' + (result.stdout ?? '').slice(-5000))
  }
  return result.stdout
}

function sql(database, input) {
  return command([
    'exec', '-i', container, 'psql', '-X', '-q', '-A', '-t',
    '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', database,
    '-f', '/dev/stdin',
  ], input)
}

await mkdir(resultsDirectory, { recursive: true })
const contextEndpoint = JSON.parse(command([
  'context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}',
]))
const localEndpoint = value =>
  /^npipe:\/+\.\/pipe\//.test(value) || /^unix:\/\/\//.test(value)
if (!localEndpoint(contextEndpoint) ||
    (!process.env.DOCKER_CONTEXT && process.env.DOCKER_HOST && !localEndpoint(process.env.DOCKER_HOST))) {
  throw new Error('Database tests require a local Docker context')
}

const authSchema = command([
  'exec', container, 'pg_dump', '-U', 'postgres', '-d', 'postgres',
  '--schema-only', '--schema=auth', '--no-owner', '--no-acl',
])
const migrations = (await readdir('supabase/migrations'))
  .filter(name => name.endsWith('.sql')).sort()
const tests = (await readdir('supabase/tests'))
  .filter(name => name.endsWith('.sql')).sort()
if (migrations.length === 0 || tests.length === 0) {
  throw new Error('Migrations and database tests are required')
}

const seed = await readFile('supabase/seed.sql', 'utf8')
const runId = Date.now() + '_' + randomUUID().replaceAll('-', '').slice(0, 8)
const existingDatabases = new Set(sql('postgres', 'select datname from pg_database;').trim().split(/\r?\n/))
try {
  for (const suffix of ['a', 'b']) {
    // Generated identifier contains only a fixed prefix, digits, hex and a/b.
    const database = 'ap_crm_s02_' + runId + '_' + suffix
    if (existingDatabases.has(database)) throw new Error('Refusing to reuse an existing database')
    sql('postgres', 'create database ' + database + ' template template0;')
    const oid = sql('postgres', "select oid from pg_database where datname = '" + database + "';").trim()
    if (!/^\d+$/.test(oid)) throw new Error('Could not record the newly created database identity')
    createdDatabases.set(database, oid)
    sql(database, 'create schema if not exists extensions;')
    sql(database, authSchema)
    sql(database, 'grant usage on schema auth to anon, authenticated, service_role;')

    for (const migration of migrations) {
      sql(database, await readFile('supabase/migrations/' + migration, 'utf8'))
    }
    sql(database, seed)
    sql(database, seed)

    const outputs = []
    for (const test of tests) {
      const output = sql(database, await readFile('supabase/tests/' + test, 'utf8'))
      if (/^not ok|^# Looks like|^Bail out!/m.test(output)) throw new Error(output)
      const count = (output.match(/^ok \d+/gm) ?? []).length
      const plan = output.match(/^1\.\.(\d+)/m)
      if (!plan || Number(plan[1]) !== count) {
        throw new Error('Invalid TAP plan: ' + output)
      }
      outputs.push({ test, assertions: count, output })
    }

    const counts = sql(database, `
      select 'customers=' || count(*) from public.customers
      union all select 'conversations=' || count(*) from public.conversations
      union all select 'messages=' || count(*) from public.messages
      union all select 'leads=' || count(*) from public.leads
      union all select 'profiles=' || count(*) from public.profiles;
    `)
    const schema = command([
      'exec', container, 'pg_dump', '-U', 'postgres', '-d', database,
      '--schema-only', '--schema=public', '--schema=crm_private', '--no-owner', '--no-acl',
    ]).split(/\r?\n/)
      .filter(line => !/^\\(?:un)?restrict /.test(line))
      .join('\n')
    const schemaHash = createHash('sha256').update(schema).digest('hex')
    if (expectedSchema && expectedSchema !== schemaHash) {
      throw new Error('Reproduced schemas differ')
    }
    expectedSchema = schemaHash
    results.push({ database, migrations, seedRuns: 2, counts, schemaHash, tests: outputs })
    await writeFile(resultsDirectory + '/database-results.json', JSON.stringify(results, null, 2))
    const assertions = outputs.reduce((total, entry) => total + entry.assertions, 0)
    console.log(database + ' migrations and seed passed; tests ' + assertions)
  }
} finally {
  const lifecycle = []
  let cleanupFailed = false
  for (const [database, oid] of createdDatabases) {
    if (!cleanup) {
      lifecycle.push({ database, oid, status: 'retained' })
      continue
    }
    try {
      // Exact process-owned name AND catalog OID must match; no prefix-based deletion.
      const currentOid = sql('postgres', "select oid from pg_database where datname = '" + database + "';").trim()
      if (existingDatabases.has(database) || currentOid !== oid) {
        throw new Error('Database identity changed; cleanup refused')
      }
      sql('postgres', 'drop database "' + database + '";')
      lifecycle.push({ database, oid, status: 'removed' })
    } catch {
      lifecycle.push({ database, oid, status: 'cleanup refused or failed; retained' })
      cleanupFailed = true
    }
  }
  await writeFile(resultsDirectory + '/database-lifecycle.json', JSON.stringify({ runId, cleanup, databases: lifecycle }, null, 2))
  if (cleanupFailed) throw new Error('Cleanup could not be completed safely. Inspect the recorded current-run identities.')
}
