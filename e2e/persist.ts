// Data survives a restart: `write` makes an account, a table with records and an attachment and
// saves what it made to a state file; after the backend has been stopped and started again,
// `check` signs in with that account and finds all of it.
//
//   TEABLE_SOCKET=<sock> bun e2e/persist.ts write <state.json>
//   (stop the backend, start it again)
//   TEABLE_SOCKET=<sock> bun e2e/persist.ts check <state.json>
const socket = process.env.TEABLE_SOCKET
const origin = process.env.TEABLE_URL ?? 'http://localhost:3000'
const [mode, stateFile] = process.argv.slice(2)
if (!['write', 'check'].includes(mode) || !stateFile) {
  console.error('usage: bun e2e/persist.ts write|check <state.json>')
  process.exit(2)
}
let cookie = ''

async function api<T = any>(method: string, path: string, body?: unknown, contentType?: string): Promise<T> {
  const raw = body instanceof Uint8Array
  const response = await fetch(path.startsWith('http') ? path : `${origin}/api${path}`, {
    method, redirect: 'manual', ...(socket ? { unix: socket } : {}),
    headers: { cookie, ...(body === undefined ? {} : { 'content-type': contentType ?? 'application/json' }) },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  } as RequestInit)
  for (const set of response.headers.getSetCookie()) {
    const [pair] = set.split(';')
    const name = pair.split('=')[0]
    cookie = [...cookie.split('; ').filter((c) => c && !c.startsWith(`${name}=`)), pair].join('; ')
  }
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return (text ? (response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) : undefined) as T
}

const names = Array.from({ length: 200 }, (_, i) => `row ${String(i + 1).padStart(3, '0')}`)
const note = `kept across a restart ${new Date().toISOString()}`

if (mode === 'write') {
  const email = `qa+persist${Date.now()}@example.com`
  const password = 'Teable-QA-2026'
  await api('POST', '/auth/signup', { email, password })
  const space = await api('POST', '/space', { name: 'Persist' })
  const base = await api('POST', '/base', { spaceId: space.id, name: 'Persist' })
  const table = await api('POST', `/base/${base.id}/table/`, {
    name: 'Rows',
    fields: [{ type: 'singleLineText', name: 'Name' }, { type: 'attachment', name: 'File' }],
    records: names.map((Name) => ({ fields: { Name } })),
    fieldKeyType: 'name',
  })
  // An attachment on the first row: its bytes live in the uploads directory, not the database.
  const rows = (await api('GET', `/table/${table.id}/record?fieldKeyType=name&take=1&orderBy=` +
    encodeURIComponent(JSON.stringify([{ fieldId: table.fields[0].id, order: 'asc' }])))).records
  const file = table.fields.find((f: any) => f.name === 'File').id
  const form = new FormData()
  form.append('file', new Blob([note], { type: 'text/plain' }), 'note.txt')
  const upload = await fetch(`${origin}/api/table/${table.id}/record/${rows[0].id}/${file}/uploadAttachment`, {
    method: 'POST', body: form, headers: { cookie }, ...(socket ? { unix: socket } : {}),
  } as RequestInit)
  if (!upload.ok) throw new Error(`upload: ${upload.status} ${(await upload.text()).slice(0, 300)}`)
  await Bun.write(stateFile, JSON.stringify({ email, password, tableId: table.id, note }, null, 2))
  console.log(`ok   wrote ${names.length} rows and an attachment as ${email}`)
} else {
  const state = await Bun.file(stateFile).json()
  await api('POST', '/auth/signin', { email: state.email, password: state.password })
  let failures = 0
  const check = (what: string, ok: boolean, detail = '') => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ` (${detail})` : ''}`)
    if (!ok) failures++
  }
  check('signed in with the account made before the restart', true, state.email)
  const records = (await api('GET', `/table/${state.tableId}/record?fieldKeyType=name&take=1000`)).records as any[]
  const got = records.map((r) => r.fields.Name).sort()
  check('every row is still there', JSON.stringify(got) === JSON.stringify(names), `${got.length} rows`)
  const withFile = records.find((r) => r.fields.File?.length)
  const attachment = withFile?.fields.File[0]
  const body = attachment ? await api<string>('GET', attachment.presignedUrl.replace(/^(https?:\/\/[^/]+)?\/api/, '')) : ''
  check('the attachment still opens with the same bytes', body === state.note, attachment?.name ?? 'no attachment')
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
  process.exit(failures ? 1 : 0)
}
