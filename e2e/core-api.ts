// Walks Teable's core features (SH-009) through its HTTP API, against a running backend.
//
//   TEABLE_SOCKET=<app socket dir>/3000.sock bun e2e/core-api.ts     backend run by acde
//   TEABLE_URL=http://localhost:3000 bun e2e/core-api.ts             backend run by hand
//   ACDEV_SESSION=vm bun e2e/core-api.ts                             the app installed in acdev vm, its
//                                                                    window open: the requests go
//                                                                    through the window (signing it in
//                                                                    as the new account)
//
// Covers what can be checked without a window: sign-up, tables with text / number / single
// select / date fields, a view's filter and sort, formula, link and rollup fields recomputed after
// an edit, CSV import and a kanban view. Real-time collaboration needs two windows; see README.
// Every run makes a new account and space, so it can run against data that is in use.
const socket = process.env.TEABLE_SOCKET
const origin = process.env.TEABLE_URL ?? 'http://localhost:3000'
let cookie = ''
let failures = 0
const acdev = Bun.which('acdev') ?? `${process.env.HOME}/.acdev/bin/acdev`
const session = process.env.ACDEV_SESSION ? ['--session', process.env.ACDEV_SESSION] : []
const throughWindow = !socket && !process.env.TEABLE_URL && session.length > 0
// The app's windows that show Teable, in the order they opened (acdev webs: NAME KIND APP WINDOW
// TITLE). The window that hosts the engine on Dopame OS (src/server.ts) is not one of them.
const teableWindows = () => Bun.spawnSync([acdev, 'webs', ...session]).stdout.toString().split('\n')
  .filter((line) => /^teable(#\d+)?\s+app\s+teable\s/.test(line) && !/background service|后台服务/.test(line))
  .map((line) => line.split(/\s+/)[0])
const web = () => teableWindows()[0] ?? 'teable'
// How long each request took (in the window: measured by the page), to show the slowest at the end.
const timings: [number, string][] = []

/** The request made by the window's page, with its session. */
function fromWindow(method: string, path: string, body: string | undefined, contentType: string) {
  const code = `(async () => { const t = performance.now()
    const r = await fetch(${JSON.stringify(`/api${path}`)}, { method: ${JSON.stringify(method)},
      ${body === undefined ? '' : `headers: { 'content-type': ${JSON.stringify(contentType)} }, body: ${JSON.stringify(body)},`} })
    return { status: r.status, text: await r.text(), ms: Math.round(performance.now() - t) } })()`
  const run = Bun.spawnSync([acdev, 'eval', web(), code, ...session], { stderr: 'pipe' })
  if (run.exitCode !== 0) throw new Error(`acdev eval: ${run.stderr.toString()}`)
  return JSON.parse(run.stdout.toString()) as { status: number; text: string; ms: number }
}

async function api<T = any>(method: string, path: string, body?: unknown, contentType = 'application/json'): Promise<T> {
  if (throughWindow) {
    const text = body instanceof Uint8Array ? new TextDecoder().decode(body) : typeof body === 'string' ? body : body === undefined ? undefined : JSON.stringify(body)
    const result = fromWindow(method, path, text, typeof body === 'object' && !(body instanceof Uint8Array) ? 'application/json' : contentType)
    timings.push([result.ms, `${method} ${path.split('?')[0]}`])
    if (result.status >= 400) throw new Error(`${method} ${path}: ${result.status} ${result.text.slice(0, 300)}`)
    return (result.text ? JSON.parse(result.text) : undefined) as T
  }
  const started = performance.now()
  const headers: Record<string, string> = { cookie }
  let payload: BodyInit | undefined
  if (body instanceof Uint8Array || typeof body === 'string') {
    headers['content-type'] = contentType
    payload = body as BodyInit
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  const response = await fetch(`${origin}/api${path}`, {
    method, headers, body: payload, redirect: 'manual', ...(socket ? { unix: socket } : {}),
  } as RequestInit)
  for (const set of response.headers.getSetCookie()) {
    const [pair] = set.split(';')
    const name = pair.split('=')[0]
    cookie = [...cookie.split('; ').filter((c) => c && !c.startsWith(`${name}=`)), pair].join('; ')
  }
  const text = await response.text()
  timings.push([Math.round(performance.now() - started), `${method} ${path.split('?')[0]}`])
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return (text ? JSON.parse(text) : undefined) as T
}

function check(what: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ` (${detail})` : ''}`)
  if (!ok) failures++
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function records(tableId: string, query = '') {
  const result = await api<{ records: { id: string; fields: Record<string, any> }[] }>(
    'GET', `/table/${tableId}/record?fieldKeyType=name${query}`)
  return result.records
}

// 1. Account
const email = `qa+${Date.now()}@example.com`
const user = await api('POST', '/auth/signup', { email, password: 'Teable-QA-2026' })
check('sign up and stay signed in', (await api('GET', '/auth/user')).id === user.id, email)

// 2. Space, base, table with four kinds of fields; filter and sort in the grid view
const space = await api('POST', '/space', { name: 'QA space' })
const base = await api('POST', '/base', { spaceId: space.id, name: 'QA base' })
const orders = await api('POST', `/base/${base.id}/table/`, {
  name: 'Orders',
  fields: [
    { type: 'singleLineText', name: 'Item' },
    { type: 'number', name: 'Qty', options: { formatting: { type: 'decimal', precision: 0 } } },
    { type: 'number', name: 'Price', options: { formatting: { type: 'decimal', precision: 2 } } },
    { type: 'singleSelect', name: 'Status', options: { choices: [{ name: 'Todo' }, { name: 'Done' }] } },
    { type: 'date', name: 'Due', options: { formatting: { date: 'YYYY-MM-DD', time: 'None', timeZone: 'Asia/Shanghai' } } },
  ],
  records: [],
})
const field = (table: any, name: string) => table.fields.find((f: any) => f.name === name).id
await api('POST', `/table/${orders.id}/record`, {
  fieldKeyType: 'name',
  records: [
    { fields: { Item: 'Apple', Qty: 3, Price: 2.5, Status: 'Done', Due: '2026-12-01' } },
    { fields: { Item: 'Pear', Qty: 1, Price: 4, Status: 'Todo', Due: '2026-12-05' } },
    { fields: { Item: 'Plum', Qty: 7, Price: 1, Status: 'Done', Due: '2026-12-09' } },
  ],
})
const all = await records(orders.id)
check('records with text, number, single select and date', all.length === 3 &&
  all.some((r) => r.fields.Item === 'Pear' && r.fields.Status === 'Todo' && String(r.fields.Due).startsWith('2026-12-0')))

const view = orders.views?.[0] ?? (await api('GET', `/table/${orders.id}/view`))[0]
await api('PUT', `/table/${orders.id}/view/${view.id}/filter`, {
  filter: { conjunction: 'and', filterSet: [{ fieldId: field(orders, 'Status'), operator: 'is', value: 'Done' }] },
})
await api('PUT', `/table/${orders.id}/view/${view.id}/sort`, {
  sort: { sortObjs: [{ fieldId: field(orders, 'Qty'), order: 'desc' }], manualSort: false },
})
const filtered = await records(orders.id, `&viewId=${view.id}`)
check('view filter (Status is Done) and sort (Qty descending)',
  filtered.map((r) => r.fields.Item).join(',') === 'Plum,Apple', filtered.map((r) => r.fields.Item).join(','))

// 3. Formula, link and rollup, recomputed after an edit
const total = await api('POST', `/table/${orders.id}/field`, {
  type: 'formula', name: 'Total',
  options: { expression: `{${field(orders, 'Qty')}} * {${field(orders, 'Price')}}` },
})
const customers = await api('POST', `/base/${base.id}/table/`, {
  name: 'Customers', fields: [{ type: 'singleLineText', name: 'Name' }], records: [{ fields: { Name: 'Ada' } }],
})
const link = await api('POST', `/table/${orders.id}/field`, {
  type: 'link', name: 'Customer', options: { relationship: 'manyOne', foreignTableId: customers.id },
})
const backLinkId = link.options.symmetricFieldId
await api('POST', `/table/${customers.id}/field`, {
  type: 'rollup', name: 'Spent', options: { expression: 'sum({values})' },
  lookupOptions: { foreignTableId: orders.id, linkFieldId: backLinkId, lookupFieldId: total.id },
})
const ada = (await records(customers.id))[0]
const apple = all.find((r) => r.fields.Item === 'Apple')!
const plum = all.find((r) => r.fields.Item === 'Plum')!
for (const order of [apple, plum]) {
  await api('PATCH', `/table/${orders.id}/record/${order.id}`, {
    fieldKeyType: 'name', record: { fields: { Customer: { id: ada.id } } },
  })
}
const spent = async () => (await records(customers.id))[0].fields.Spent
const totalOf = async (id: string) => (await records(orders.id)).find((r) => r.id === id)!.fields.Total
check('formula Qty × Price', (await totalOf(apple.id)) === 7.5, String(await totalOf(apple.id)))
// Rollups over links are recomputed in the background: give them a moment.
let linked = await spent()
for (let i = 0; i < 20 && linked !== 14.5; i++) { await sleep(250); linked = await spent() }
check('rollup over a link (sum of linked totals)', linked === 14.5, String(linked))
await api('PATCH', `/table/${orders.id}/record/${apple.id}`, { fieldKeyType: 'name', record: { fields: { Qty: 10 } } })
let after = await spent()
for (let i = 0; i < 20 && after !== 32; i++) { await sleep(250); after = await spent() }
check('formula and rollup follow an edit of the source', (await totalOf(apple.id)) === 25 && after === 32,
  `total ${await totalOf(apple.id)}, spent ${after}`)

// 5. CSV import and a kanban view
const csv = 'Name,Score,Team\nAlice,90,Red\nBob,75,Blue\nCarol,82,Red\nDan,60,Green\n'
const bytes = new TextEncoder().encode(csv)
const signature = await api('POST', '/attachments/signature', { contentType: 'text/csv', contentLength: bytes.length, type: 5 })
await api(signature.uploadMethod ?? 'PUT', signature.url.replace(/^.*\/api/, ''), bytes, 'text/csv')
const uploaded = await api('POST', `/attachments/notify/${signature.token}?filename=people.csv`)
const analyzed = await api('GET', `/import/analyze?attachmentUrl=${encodeURIComponent(uploaded.presignedUrl)}&fileType=csv`)
const worksheets = Object.fromEntries(Object.entries(analyzed.worksheets as Record<string, any>).map(([key, sheet]) => [key, {
  name: sheet.name, useFirstRowAsHeader: true, importData: true,
  columns: sheet.columns.map((column: any, index: number) => ({ ...column, sourceColumnIndex: index })),
}]))
const imported = await api('POST', `/import/${base.id}`, {
  worksheets, attachmentUrl: uploaded.presignedUrl, fileType: 'csv', tz: 'Asia/Shanghai',
})
const people = (Array.isArray(imported) ? imported[0] : imported)
let rows: Awaited<ReturnType<typeof records>> = []
for (let i = 0; i < 40 && rows.length < 4; i++) { await sleep(500); rows = await records(people.id) }
const table = await api('GET', `/table/${people.id}?includeContent=true`).catch(() => undefined)
const fieldNames = (await api('GET', `/table/${people.id}/field`)).map((f: any) => f.name)
check('CSV import: 4 rows, columns Name / Score / Team',
  rows.length === 4 && ['Name', 'Score', 'Team'].every((n) => fieldNames.includes(n)),
  `${rows.length} rows, ${fieldNames.join('/')}${table ? '' : ''}`)

const teamFieldId = (await api('GET', `/table/${people.id}/field`)).find((f: any) => f.name === 'Team').id
const teamField = await api('GET', `/table/${people.id}/field/${teamFieldId}`)
if (teamField.type !== 'singleSelect') {
  await api('PUT', `/table/${people.id}/field/${teamFieldId}/convert`, { type: 'singleSelect', name: 'Team' })
}
const board = await api('POST', `/table/${people.id}/view`, { type: 'kanban', name: 'By team', options: { stackFieldId: teamFieldId } })
check('kanban view stacked by a single select', board.type === 'kanban' && board.options?.stackFieldId === teamFieldId,
  `Team was ${teamField.type}`)

const slowest = timings.sort((a, b) => b[0] - a[0]).slice(0, 5)
console.log(`\n${timings.length} requests; slowest: ${slowest.map(([ms, what]) => `${what} ${ms} ms`).join(', ')}`)
console.log(failures ? `${failures} check(s) failed` : 'all checks passed')
process.exit(failures ? 1 : 0)
