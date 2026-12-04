// Real-time collaboration (SH-009 core feature 4): the same table open in two windows; cells
// edited and a record added in one window show up live in the other.
//
//   acdev dev                                   (in another terminal; the app window open)
//   TEABLE_SOCKET=<app socket dir>/3000.sock bun e2e/realtime-window.ts
//
//   ACDEV_SESSION=vm bun e2e/realtime-window.ts (the installed app on the screen of acdev vm, its
//                                               window open; the API calls go through window 1)
//
// The script signs up a new account over the API and makes a kanban board, opens a second window
// (as the app's File › New window does: acde:open with newWindow), signs both windows in as that
// account (the earlier sign-in is replaced) and opens the board in both. Window 1 then renames a card, moves another to a different stack and
// adds a record, through the same API calls its page makes; window 2 has to show all three. A
// marker set on window 2's page before the edits must still be there afterwards, so the updates
// came over the live connection, not from a reload.
const socket = process.env.TEABLE_SOCKET
const origin = process.env.TEABLE_URL ?? 'http://localhost:3000'
let cookie = ''
// acdev on PATH, else where its installer puts it.
const acdev = Bun.which('acdev') ?? `${process.env.HOME}/.acdev/bin/acdev`
const session = process.env.ACDEV_SESSION ? ['--session', process.env.ACDEV_SESSION] : []
// No way to the backend from here (a session in acdev vm): the API calls go through window 1.
const throughWindow = !socket && !process.env.TEABLE_URL && session.length > 0

async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  if (throughWindow) {
    const { status, text } = inWindow(`fetch('/api${path}', {
      method: '${method}', ${body === undefined ? '' : `headers: { 'content-type': 'application/json' }, body: JSON.stringify(${JSON.stringify(body)}),`}
    }).then(async (r) => ({ status: r.status, text: await r.text() }))`, firstWindow())
    if (status >= 400) throw new Error(`${method} ${path}: ${status} ${text.slice(0, 300)}`)
    return (text ? JSON.parse(text) : undefined) as T
  }
  const response = await fetch(`${origin}/api${path}`, {
    method, redirect: 'manual', ...(socket ? { unix: socket } : {}),
    headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  } as RequestInit)
  for (const set of response.headers.getSetCookie()) {
    const [pair] = set.split(';')
    const name = pair.split('=')[0]
    cookie = [...cookie.split('; ').filter((c) => c && !c.startsWith(`${name}=`)), pair].join('; ')
  }
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
  return (text ? JSON.parse(text) : undefined) as T
}

// Runs code in the window through acdev and returns its JSON result.
function inWindow(code: string, web = viewer): any {
  const run = Bun.spawnSync([acdev, 'eval', web, code, ...session], { stderr: 'pipe' })
  if (run.exitCode !== 0) throw new Error(`acdev eval: ${run.stderr.toString()}`)
  return JSON.parse(run.stdout.toString())
}

async function waitInWindow(what: string, code: string, timeoutMs = 20000, web = viewer) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    // While the page loads, the code may fail (no body yet): ask again.
    if ((() => { try { return inWindow(code, web) } catch { return false } })() === true) return Date.now() - start
    await Bun.sleep(250)
  }
  throw new Error(`window never showed: ${what}`)
}

let failures = 0
function check(what: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ` (${detail})` : ''}`)
  if (!ok) failures++
}

// The app's windows that show Teable, in the order they opened (acdev webs: NAME KIND APP WINDOW
// TITLE). The window that hosts the engine on Dopame OS (src/server.ts) is not one of them.
const teableWindows = () => Bun.spawnSync([acdev, 'webs', ...session]).stdout.toString().split('\n')
  .filter((line) => /^teable(#\d+)?\s+app\s+teable\s/.test(line) && !/background service|后台服务/.test(line))
  .map((line) => line.split(/\s+/)[0])
const firstWindow = () => teableWindows()[0] ?? 'teable'

const email = `qa+rt${Date.now()}@example.com`
const password = 'Teable-QA-2026'
await api('POST', '/auth/signup', { email, password })
const space = await api('POST', '/space', { name: 'Realtime' })
const base = await api('POST', '/base', { spaceId: space.id, name: 'Realtime' })
const table = await api('POST', `/base/${base.id}/table/`, {
  name: 'People',
  fields: [
    { type: 'singleLineText', name: 'Name' },
    { type: 'singleSelect', name: 'Team', options: { choices: [{ name: 'Red' }, { name: 'Blue' }] } },
  ],
  records: [{ fields: { Name: 'Alice', Team: 'Red' } }, { fields: { Name: 'Bob', Team: 'Red' } }],
  fieldKeyType: 'name',
})
const team = table.fields.find((f: any) => f.name === 'Team').id
const board = await api('POST', `/table/${table.id}/view`, { type: 'kanban', name: 'Board', options: { stackFieldId: team } })
const people = (await api('GET', `/table/${table.id}/record?fieldKeyType=name`)).records as any[]
const id = (name: string) => people.find((r) => r.fields.Name === name).id

// A second window, if only one is open: opened by window 1 as File › New window does.
const openedSecond = teableWindows().length < 2
if (openedSecond) {
  try {
    inWindow(`import('acde:open').then((m) => m.open('teable', null, { newWindow: true })).then(() => true)`, firstWindow())
  } catch {}
}
for (let i = 0; i < 80 && teableWindows().length < 2; i++) await Bun.sleep(250)
// Where no second window opens (acdev dev of acdev 1.2.3 runs one window per app): this script
// is the other client, editing over the API.
const [first, second] = teableWindows()
const twoWindows = second !== undefined
console.log(twoWindows ? 'two windows' : 'one window; the other client is this script, over the API')

// Both windows: signed in as the same account (one cookie jar), showing the board.
const editor = twoWindows ? first : '', viewer = twoWindows ? second : first ?? 'teable'
const windows = twoWindows ? [editor, viewer] : [viewer]
// Each window signs in (on Dopame OS each has a sandbox, and cookies, of its own).
for (const web of windows) {
  await waitInWindow(`${web} loaded`, `document.readyState === 'complete'`, 60000, web)
  inWindow(`fetch('/api/auth/signin', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(${JSON.stringify({ email, password })}) }).then((r) => r.status)`, web)
}
for (const web of windows) {
  inWindow(`location.href = '/base/${base.id}/table/${table.id}/${board.id}'; true`, web)
}
for (const web of windows) {
  await waitInWindow(`the board in ${web}`,
    `document.body?.innerText.includes('Alice') && document.body?.innerText.includes('Bob')`, 60000, web)
}
// The board is wider than a new window (800 px) and Teable draws only the cards of the stacks in
// view, so the windows are made wide: Uncategorized, Red and Blue side by side. (After the board
// has loaded: on acdes 0.2.1 a full page load gives the window its default size again.)
// Their sizes are put back at the end: Teable's page remembers the last size for the next load.
const sizes = new Map<string, [number, number]>()
for (const web of windows) {
  try {
    sizes.set(web, JSON.parse(String(inWindow(`JSON.stringify([innerWidth, innerHeight])`, web))))
    inWindow(`import('acde:window').then((m) => m.window.setBounds({ width: 1240, height: 600 })).then(() => true)`, web)
  } catch {}
}

// Which stack a card is in: the nearest ancestor whose text starts with a stack's name.
const stackOf = (name: string) => `(() => {
  const card = [...document.querySelectorAll('div')].reverse().find((d) => d.innerText?.trim() === ${JSON.stringify(name)})
  for (let el = card; el; el = el.parentElement) {
    const head = el.innerText?.trim().split('\\n')[0]
    if (['Red', 'Blue'].includes(head)) return head
  }
  return null
})()`
check('the board is open', windows.every((web) => inWindow(stackOf('Alice'), web) === 'Red'))

// Window 1 edits, the way its page does: the record API with the page's own session.
const fromEditor = (method: string, path: string, body: unknown) => twoWindows
  ? inWindow(`fetch('/api${path}', {
      method: '${method}', headers: { 'content-type': 'application/json' }, body: JSON.stringify(${JSON.stringify(body)}),
    }).then((r) => r.status)`, editor)
  : api(method, path, body)
inWindow(`window.__qaMarker = 'before'; true`)
const record = (name: string) => `/table/${table.id}/record/${id(name)}`
await fromEditor('PATCH', record('Bob'), { fieldKeyType: 'name', record: { fields: { Name: 'Bobby' } } })
check('a cell edited by the other client shows up', true,
  `${await waitInWindow('the card renamed to Bobby', `document.body?.innerText.includes('Bobby')`)} ms`)
await fromEditor('PATCH', record('Alice'), { fieldKeyType: 'name', record: { fields: { Team: 'Blue' } } })
check('a card moved by the other client moves', true,
  `${await waitInWindow('Alice in the Blue stack', `${stackOf('Alice')} === 'Blue'`)} ms`)
await fromEditor('POST', `/table/${table.id}/record`, { fieldKeyType: 'name', records: [{ fields: { Name: 'Carol', Team: 'Blue' } }] })
check('a record added by the other client shows up', true,
  `${await waitInWindow('the new card Carol in Blue', `${stackOf('Carol')} === 'Blue'`)} ms`)
check('no reload in between', inWindow(`window.__qaMarker`) === 'before')

// The window this script opened is closed again (a later run starts from one window).
if (twoWindows && openedSecond) {
  try {
    inWindow(`import('acde:window').then((m) => m.window.close()).then(() => true)`)
  } catch {}
}

for (const web of teableWindows()) {
  const size = sizes.get(web)
  if (!size) continue
  try {
    inWindow(`import('acde:window').then((m) => m.window.setBounds({ width: ${size[0]}, height: ${size[1]} })).then(() => true)`, web)
  } catch {}
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
process.exit(failures ? 1 : 0)
