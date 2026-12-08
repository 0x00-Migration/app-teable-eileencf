// The five SH-009 core features done by hand, so to speak: every step is a real mouse click or
// key press on what the window shows, found by its visible text. Nothing is done through Teable's
// API; it is only read afterwards, to check the step (the grid is drawn on a canvas, its cells
// have no text to read), next to what the page shows. One thing is not mouse or keyboard: the
// window's size, set through acde:window before the tables are made (an app's window has no edge
// to drag).
//
// On the screen of acdev vm, with the installed app's window open and the guest's QMP socket at
// hand (acdev input does not reach an app's window in that session, so mouse and keys go in as
// the guest's own pointer and keyboard):
//
//   ACDEV_SESSION=vm UI_WALK_QMP=<the vm's run/qmp.sock> bun e2e/ui-walk.ts
//
// Without UI_WALK_QMP the input goes through acdev input (acdev dev on this machine).
//
// A run signs up a new account (signing the current one out first) and makes a space, a base and
// tables in it. UI_WALK_EMAIL=<that account's address> runs it a second time on the first run's
// data: the same account, space and base, checking first that what the first run made is still
// there.
// The CSV import picks e2e/people.csv in the system's file dialog: put a copy where the app's
// machine has it and name it in UI_WALK_CSV (default /home/tester/Documents/people.csv).
// UI_WALK_IMPORT=list picks it in Teable's own list instead (Table > New Table from File,
// Ctrl+Shift+F; the file has to be right in Documents), and UI_WALK_IMPORT=open hands it to Teable
// with acdev open (the app's "open with" handler): for a system whose file dialog does not come up.
// UI_WALK_SCREEN=<width>x<height> is the guest's screen (default 1280x800).
// UI_WALK_SHOTS=<dir> keeps a screenshot per step and one at a failure.
// Each step prints its whole time and the time from its last click or key to the result. The
// second over 10 s fails the run, and so does an error message on the page.
//
//   bun e2e/ui-walk.ts probe dump          (for writing steps: what can be clicked now)
//   bun e2e/ui-walk.ts probe click <text> | type <text> | key <key> | eval <js> | shot <file>
import { mkdirSync } from 'node:fs'

const acdev = Bun.which('acdev') ?? `${process.env.HOME}/.acdev/bin/acdev`
const session = process.env.ACDEV_SESSION ? ['--session', process.env.ACDEV_SESSION] : []
const shots = process.env.UI_WALK_SHOTS
const SLOW_MS = 10000

// The app's windows that show Teable, in the order they opened. The window that hosts the engine
// on Dopame OS (src/server.ts) is not one of them.
const teableWindows = () => Bun.spawnSync([acdev, 'webs', ...session]).stdout.toString().split('\n')
  .filter((line) => /^teable(#\d+)?\s+app\s+teable\s/.test(line) && !/background service|后台服务/.test(line))
  .map((line) => line.split(/\s+/)[0])
let web = teableWindows()[0] ?? 'teable'

function evalIn(code: string, where = web): any {
  const run = Bun.spawnSync([acdev, 'eval', where, code, ...session], { stderr: 'pipe' })
  if (run.exitCode !== 0) throw new Error(`acdev eval: ${run.stderr.toString().slice(0, 300)}`)
  const out = run.stdout.toString()
  return out.trim() ? JSON.parse(out) : undefined
}
// Mouse and keyboard. In an acdev dev session: acdev input, on the page. In acdev vm, where acdev
// input does not reach an app's window (its page runs in another process), through the guest's
// own mouse and keyboard: UI_WALK_QMP=<the VM's QMP socket> (run/qmp.sock in the VM's directory),
// UI_WALK_SCREEN=<width>x<height> of its screen (default 1280x800).
const qmpPath = process.env.UI_WALK_QMP
const [screenW, screenH] = (process.env.UI_WALK_SCREEN ?? '1280x800').split('x').map(Number)
let qmpSocket: import('node:net').Socket | undefined
let qmpWaiting: ((answer: any) => void)[] = []
async function qmp(execute: string, args?: unknown): Promise<any> {
  if (!qmpSocket) {
    const { connect } = await import('node:net')
    qmpSocket = connect(qmpPath!)
    let buffer = ''
    qmpSocket.on('data', (chunk) => {
      buffer += chunk.toString()
      for (let i; (i = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(i + 1)) {
        const message = JSON.parse(buffer.slice(0, i))
        if ('return' in message || 'error' in message) qmpWaiting.shift()?.(message)
      }
    })
    await new Promise((resolve, reject) => { qmpSocket!.once('data', resolve); qmpSocket!.once('error', reject) })
    await qmp('qmp_capabilities')
  }
  return new Promise((resolve) => {
    qmpWaiting.push(resolve)
    qmpSocket!.write(JSON.stringify(args ? { execute, arguments: args } : { execute }) + '\n')
  })
}
const qmpEvents = (events: unknown[]) => qmp('input-send-event', { events })
const qmpAt = (x: number, y: number) => [
  { type: 'abs', data: { axis: 'x', value: Math.round(x * 32767 / screenW) } },
  { type: 'abs', data: { axis: 'y', value: Math.round(y * 32767 / screenH) } }]
const qmpMove = (x: number, y: number) => qmpEvents(qmpAt(x, y))
// A US keyboard: the key and whether Shift is held, for each character.
const plain = "`1234567890-=[]\\;',./", shifted = '~!@#$%^&*()_+{}|:"<>?'
const names: Record<string, string> = { '`': 'grave_accent', '-': 'minus', '=': 'equal', '[': 'bracket_left', ']': 'bracket_right',
  '\\': 'backslash', ';': 'semicolon', "'": 'apostrophe', ',': 'comma', '.': 'dot', '/': 'slash', ' ': 'spc', '\n': 'ret', '\t': 'tab' }
function qcode(char: string): [string, boolean] {
  if (/[a-z0-9]/.test(char)) return [char, false]
  if (/[A-Z]/.test(char)) return [char.toLowerCase(), true]
  if (names[char]) return [names[char], false]
  const i = shifted.indexOf(char)
  if (i >= 0) { const base = plain[i]; return [names[base] ?? base, true] }
  throw new Error(`no key for ${JSON.stringify(char)}`)
}
const special: Record<string, string> = { Enter: 'ret', Escape: 'esc', Backspace: 'backspace', Tab: 'tab', Delete: 'delete', Control: 'ctrl',
  Shift: 'shift', Alt: 'alt', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ' ': 'spc' }
const qkey = (key: string, down: boolean) => ({ type: 'key', data: { down, key: { type: 'qcode', data: special[key] ?? qcode(key)[0] } } })

// Where a window's page is on the screen: the pointer is moved to a screen point and the page
// says where it saw it. Kept on the page, so a full page load (which also gives the window its
// default place and size again) asks anew.
async function origin(where: string): Promise<[number, number]> {
  const kept = evalIn(`window.__qaOrigin ?? null`, where)
  if (kept) return kept
  evalIn(`window.__qaMove = null; window.addEventListener('mousemove', (e) => { window.__qaMove = [e.clientX, e.clientY] }, true); true`, where)
  for (const [x, y] of [[640, 400], [760, 470], [520, 330], [900, 560]]) {
    await qmpMove(x - 3, y - 3); await Bun.sleep(80); await qmpMove(x, y); await Bun.sleep(150)
    const seen = evalIn(`window.__qaMove`, where)
    if (seen) {
      const at: [number, number] = [x - seen[0], y - seen[1]]
      evalIn(`window.__qaOrigin = ${JSON.stringify(at)}; true`, where)
      return at
    }
  }
  throw new Error(`${where} is not in front on the screen`)
}

let wheelDown: 'wheel-up' | 'wheel-down' | undefined
type Event = { type: string; x?: number; y?: number; dx?: number; dy?: number; button?: string; key?: string; text?: string; ms?: number }
async function input(events: Event[], where = web) {
  if (!qmpPath) {
    const run = Bun.spawnSync([acdev, 'input', where, JSON.stringify(events), ...session], { stderr: 'pipe' })
    if (run.exitCode !== 0) throw new Error(`acdev input: ${run.stderr.toString().slice(0, 300)}`)
    return
  }
  for (const event of events) {
    if (event.type === 'move' || event.type === 'down' || event.type === 'up') {
      const [ox, oy] = await origin(where)
      if (event.type === 'move') { await qmpMove(ox + event.x! - 2, oy + event.y! - 2); await Bun.sleep(40); await qmpMove(ox + event.x!, oy + event.y!); await Bun.sleep(80) }
      // With the position: the guest's pointer device reports a button only along with one.
      else await qmpEvents([...qmpAt(ox + event.x!, oy + event.y!), { type: 'btn', data: { down: event.type === 'down', button: event.button ?? 'left' } }])
      await Bun.sleep(40)
    } else if (event.type === 'keydown' || event.type === 'keyup') await qmpEvents([qkey(event.key!, event.type === 'keydown')])
    else if (event.type === 'text') {
      for (const char of event.text!) {
        const [code, shift] = qcode(char)
        const press = (data: string, down: boolean) => ({ type: 'key', data: { down, key: { type: 'qcode', data } } })
        await qmpEvents([...(shift ? [press('shift', true)] : []), press(code, true), press(code, false), ...(shift ? [press('shift', false)] : [])])
        await Bun.sleep(12)
      }
    } else if (event.type === 'wheel') {
      // A notch scrolls 15 px. Which of the guest's two wheel buttons is the page's way down (deltaY > 0)
      // depends on the system: "wheel-up" on the Dopame OS of 2026-12-03 and 12-05, "wheel-down" on that
      // of 2026-12-08. So the first notch is watched on the page, and turned back.
      const [ox, oy] = await origin(where)
      await qmpMove(ox + event.x!, oy + event.y!)
      const notch = async (button: string) => {
        await qmpEvents([...qmpAt(ox + event.x!, oy + event.y!), { type: 'btn', data: { down: true, button } }])
        await qmpEvents([...qmpAt(ox + event.x!, oy + event.y!), { type: 'btn', data: { down: false, button } }])
        await Bun.sleep(15)
      }
      if (!wheelDown) {
        evalIn(`window.__qaWheel = 0; window.addEventListener('wheel', (e) => { window.__qaWheel = e.deltaY }, { capture: true, passive: true, once: true }); true`, where)
        await notch('wheel-up')
        await Bun.sleep(150)
        const seen = evalIn(`window.__qaWheel`, where)
        if (!seen) throw new Error(`a wheel notch at ${event.x},${event.y} did not reach the page of ${where}`)
        wheelDown = seen > 0 ? 'wheel-up' : 'wheel-down'
        await notch('wheel-down')
        await Bun.sleep(150)
      }
      const button = event.dy! > 0 === (wheelDown === 'wheel-up') ? 'wheel-up' : 'wheel-down'
      for (let i = 0; i < Math.max(1, Math.round(Math.abs(event.dy!) / 15)); i++) await notch(button)
    } else if (event.type === 'wait') await Bun.sleep(event.ms!)
  }
}
function shot(name: string) {
  if (!shots) return
  mkdirSync(shots, { recursive: true })
  Bun.spawnSync([acdev, 'screen', '-o', `${shots}/${name}.png`, ...session])
}

// Page-side helpers, sent with every call (a full page load wipes anything left on the page).
const lib = `
const vis = (el) => {
  const r = el.getBoundingClientRect(), s = getComputedStyle(el)
  return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' &&
    r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
}
const label = (el) => (el.innerText || el.value || el.getAttribute('placeholder') || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().replace(/\\s+/g, ' ')
const point = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left + Math.min(r.width / 2, 400)), Math.round(r.top + r.height / 2)] }
// Not under something else (a dialog, a menu): what a click at its middle would hit.
const onTop = (el) => { const [x, y] = point(el); const hit = document.elementFromPoint(x, y); return !!hit && (el.contains(hit) || hit.contains(el)) }
const clickable = 'button, a, input, textarea, select, label, [role], [contenteditable=true], [data-state], [cmdk-item], li, canvas, svg'
`
// The smallest visible element whose text is (or, with a trailing *, starts with) the given text;
// "css:<selector>" takes the first visible match of a selector, "js:<expression>" the element (or
// the first visible of the elements) the expression gives.
const findCode = (target: string, nth = 0) => `(() => { ${lib}
  const target = ${JSON.stringify(target)}
  let found
  if (target.startsWith('css:')) found = [...document.querySelectorAll(target.slice(4))].filter(vis)
  else if (target.startsWith('js:')) found = [(0, eval)(target.slice(3))].flat().filter((el) => el && vis(el))
  else {
    const prefix = target.endsWith('*'), want = prefix ? target.slice(0, -1) : target
    const match = (el) => { const t = label(el); return prefix ? t.startsWith(want) : t === want }
    found = [...document.querySelectorAll('body *')].filter((el) => vis(el) && match(el) && onTop(el))
    // The innermost ones: an element none of whose children also matches.
    found = found.filter((el) => ![...el.children].some((c) => found.includes(c)))
  }
  const el = found[${nth}]
  return el ? { at: point(el), tag: el.tagName.toLowerCase(), count: found.length } : null
})()`

type Opts = { nth?: number; timeout?: number; where?: string }
// Every wait that took longer than SLOW_MS, whatever it was allowed: the run fails on them.
const slow: string[] = []
async function waitFor<T>(what: string, probe: () => T | null | undefined | false, timeout = SLOW_MS): Promise<{ value: T; ms: number }> {
  const start = Date.now()
  for (;;) {
    let value: T | null | undefined | false
    try { value = probe() } catch { value = null }
    if (value) {
      const ms = Date.now() - start
      if (ms > SLOW_MS) slow.push(`${what}: ${ms} ms`)
      return { value, ms }
    }
    if (Date.now() - start > timeout) throw new Error(`never showed: ${what}`)
    await Bun.sleep(200)
  }
}
// Where to click: once it has stopped moving (panels slide in, lists grow).
function locate(target: string, o: Opts = {}) {
  let last = ''
  return waitFor(`"${target}"`, () => {
    const found = evalIn(findCode(target, o.nth), o.where) as { at: [number, number] } | null
    const now = JSON.stringify(found?.at ?? null)
    const still = found !== null && now === last
    last = now
    return still ? found : null
  }, o.timeout)
}

async function clickAt([x, y]: [number, number], where = web, button = 'left') {
  await input([{ type: 'move', x, y }, { type: 'wait', ms: 60 }, { type: 'down', x, y, button }, { type: 'up', x, y, button }], where)
}
async function click(target: string, o: Opts = {}) {
  const { value } = await locate(target, o)
  await clickAt(value.at, o.where)
  await Bun.sleep(250)
}
async function doubleClickAt(at: [number, number], where = web) {
  const [x, y] = at
  await input([{ type: 'move', x, y }, { type: 'down', x, y, button: 'left' }, { type: 'up', x, y, button: 'left' },
    { type: 'wait', ms: 80 }, { type: 'down', x, y, button: 'left' }, { type: 'up', x, y, button: 'left' }], where)
  await Bun.sleep(250)
}
const type = (text: string, where = web) => input([{ type: 'text', text }], where)
const wheel = (at: [number, number], dy: number, where = web) => input([{ type: 'wheel', x: at[0], y: at[1], dx: 0, dy }], where)
function key(name: string, where = web, mods: string[] = []) {
  return input([...mods.map((m) => ({ type: 'keydown', key: m })), { type: 'keydown', key: name }, { type: 'keyup', key: name },
    ...mods.reverse().map((m) => ({ type: 'keyup', key: m }))], where)
}
// Click a field, replace what it holds, type.
async function fill(target: string, text: string, o: Opts = {}) {
  await click(target, o)
  await key('a', o.where, ['Control'])
  await key('Backspace', o.where)
  await type(text, o.where)
  await Bun.sleep(150)
}
const pageText = (where = web) => String(evalIn(`document.body ? document.body.innerText : ''`, where) ?? '')
const shows = (text: string | RegExp, where = web) => { const t = pageText(where); return typeof text === 'string' ? t.includes(text) : text.test(t) }
// Error toasts and error pages Teable (or Next.js) puts on the page.
const pageErrors = (where = web) => evalIn(`(() => { ${lib}
  const toasts = [...document.querySelectorAll('[data-sonner-toast][data-type=error], [role=alert], .toast-error')].filter(vis).map(label)
  const text = document.body ? document.body.innerText : ''
  const page = /Application error|Unhandled Runtime Error|Internal Server Error|This page could not be found|Something went wrong/.exec(text)
  return [...toasts, ...(page ? [page[0]] : [])].filter(Boolean)
})()`, where) as string[]

// What can be clicked now, one line each; with overlay: only what is in the dialogs, menus and popovers.
const dump = (where = web, overlay = false) => evalIn(`(() => { ${lib}
  const seen = new Set()
  const layers = ${overlay} ? [...document.querySelectorAll('[role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-radix-popper-content-wrapper], [cmdk-root]')] : null
  return location.pathname + '\\n' + [...document.querySelectorAll(clickable)].filter((el) => vis(el) && onTop(el) && (!layers || layers.some((l) => l.contains(el)))).map((el) => {
    const [x, y] = point(el), r = el.getBoundingClientRect()
    const line = el.tagName.toLowerCase() + (el.getAttribute('role') ? '[' + el.getAttribute('role') + ']' : '') + (el.type && el.tagName === 'INPUT' ? ':' + el.type : '') +
      ' "' + label(el).slice(0, 50) + '" ' + x + ',' + y + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + (el.id ? ' #' + el.id : '') + (el.getAttribute('data-testid') ? ' @' + el.getAttribute('data-testid') : '')
    if (seen.has(line)) return null; seen.add(line); return line
  }).filter(Boolean).join('\\n')
})()`, where) as string

// ---- probe mode -------------------------------------------------------------------------------
if (process.argv[2] === 'probe') {
  const [, , , command, ...rest] = process.argv
  if (process.env.UI_WEB) web = process.env.UI_WEB
  const arg = rest.join(' ')
  if (command === 'dump') console.log(dump())
  else if (command === 'top') console.log(dump(web, true))
  else if (command === 'click') { await click(arg, { timeout: 4000 }); await Bun.sleep(500); console.log(dump()) }
  else if (command === 'at') { await clickAt(rest.map(Number) as [number, number]); await Bun.sleep(500); console.log(dump()) }
  else if (command === 'right') { await clickAt(rest.map(Number) as [number, number], web, 'right'); await Bun.sleep(500); console.log(dump(web, true)) }
  else if (command === 'dbl') { await doubleClickAt(rest.map(Number) as [number, number]); await Bun.sleep(500); console.log(dump()) }
  else if (command === 'type') await type(arg)
  else if (command === 'wheel') { const [x, y, dy] = rest.map(Number); await wheel([x, y], dy); await Bun.sleep(400); console.log(dump(web, true)) }
  else if (command === 'key') { const keys = arg.split('+'); await key(keys.pop()!, web, keys) }
  else if (command === 'eval') console.log(JSON.stringify(evalIn(arg)))
  else if (command === 'text') console.log(pageText())
  else if (command === 'shot') Bun.spawnSync([acdev, 'screen', '-o', arg, ...session])
  else console.log('probe dump | top | click <text> | at <x> <y> | right <x> <y> | dbl <x> <y> | wheel <x> <y> <dy> | type <text> | key <key> | eval <js> | text | shot <file>')
  process.exit(0)
}

// ---- the walk ---------------------------------------------------------------------------------
let failures = 0
let stepNo = 0
// One step: do it, wait until the page shows the result, note how long that took and whether the
// page shows an error.
async function step(what: string, action: () => Promise<void>, done: () => unknown, timeout = 30000) {
  stepNo++
  const start = Date.now()
  try {
    await action()
    const acted = Date.now()
    await waitFor(what, () => done(), timeout)
    // How long the page took to show the result of the step's last click or key. (The whole step
    // is many clicks, each found on the page first, so its time says little.)
    const answer = Date.now() - acted, ms = Date.now() - start
    const errors = pageErrors()
    const waited = slow.splice(0)
    const ok = errors.length === 0 && waited.length === 0
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} (${ms} ms; result shown ${answer} ms after the last input)${waited.length ? ` waited too long for ${waited.join(', ')}` : ''}${errors.length ? ` page shows: ${errors.join(' | ')}` : ''}`)
    if (!ok) failures++
    shot(`${String(stepNo).padStart(2, '0')}-${ok ? 'ok' : 'fail'}`)
  } catch (error) {
    failures++
    console.log(`FAIL ${what}: ${(error as Error).message}`)
    shot(`${String(stepNo).padStart(2, '0')}-fail`)
    console.log(`--- on the page now:\n${(() => { try { return dump() } catch { return '(no page)' } })()}`)
    throw error
  }
}

// ---- what the steps click ---------------------------------------------------------------------
const all = (selector: string, text: string) =>
  `js:[...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => { const t = (e.innerText || '').trim().replace(/\\s+/g, ' '); return ${text.endsWith('*') ? `t.startsWith(${JSON.stringify(text.slice(0, -1))})` : `t === ${JSON.stringify(text)}`} })`
const menuItem = (text: string) => all('[role=menuitem]', text)
const option = (text: string) => all('[role=option]', text)
const inDialog = (text: string) => all('[role=dialog] button, [role=alertdialog] button, [role=dialog] label', text)
const inPanel = (text: string) => all('[role=region] button', text)
const leaf = (text: string) => `js:[...document.querySelectorAll('div, span, p, a')].filter((e) => e.children.length === 0 && (e.innerText || '').trim() === ${JSON.stringify(text)})`
const userMenu = `js:[...document.querySelectorAll('button[aria-haspopup=menu]')].filter((b) => { const r = b.getBoundingClientRect(); return r.top > innerHeight - 70 && r.left < 150 && r.width > 100 })`
const sidebarCreate = `js:[...document.querySelectorAll('button')].filter((b) => b.innerText.trim() === 'Create' && !b.closest('[role=region], [role=dialog]'))`
// A table in the sidebar; with several of that name, the last (the newest).
const tableItem = (name: string) => `js:[...document.querySelectorAll('[role=treeitem]')].filter((t) => t.innerText.trim() === ${JSON.stringify(name)}).reverse()`
const tableMenu = (name: string) => `js:[...document.querySelectorAll('[role=treeitem]')].filter((t) => t.innerText.trim() === ${JSON.stringify(name)}).reverse().slice(0, 1).flatMap((t) => [...t.querySelectorAll('button[aria-haspopup=menu]')]).reverse()`
const dialogOpen = () => evalIn(`!!document.querySelector('[role=dialog], [role=alertdialog]')`) as boolean
const panelOpen = () => evalIn(`(() => { ${lib} return !![...document.querySelectorAll('[role=region]')].find((r) => vis(r) && r.getBoundingClientRect().width > 300 && r.querySelector('input')) })()`) as boolean
const path = () => String(evalIn('location.pathname'))

// Reading back what the steps did: the grid is a canvas, so its cells are read through the API,
// as the signed-in page. (Only reads: every change is made with the mouse and the keyboard.)
const get = (url: string, where = web) => evalIn(`fetch(${JSON.stringify(url)}).then((r) => r.json())`, where)
const here = () => /\/base\/([^/]+)(?:\/table\/([^/]+)(?:\/([^/]+))?)?/.exec(path())?.slice(1) ?? []
const tables = () => get(`/api/base/${here()[0]}/table`) as { id: string; name: string }[]
const tableId = (name: string) => tables().filter((t) => t.name === name).at(-1)?.id
// The records of a table as {field name: value}, in the order of the view on the page when it is that table's.
function records(name?: string): Record<string, any>[] {
  const [, shown, view] = here()
  const id = name ? tableId(name) : shown
  return get(`/api/table/${id}/record?fieldKeyType=name${id === shown && view ? `&viewId=${view}` : ''}`).records.map((r: any) => r.fields)
}
const fieldNames = (name?: string) => (get(`/api/table/${name ? tableId(name) : here()[1]}/field`) as any[]).map((f) => f.name)

// The grid: a 72 px row header, 150 px columns, 32 px rows (Teable's defaults; the walk resizes none).
const gridBox = () => evalIn(`(() => { ${lib}
  const boxes = [...document.querySelectorAll('canvas')].filter((c) => vis(c) && !c.closest('[role=dialog]')).map((c) => c.getBoundingClientRect())
  const box = boxes.sort((a, b) => b.width * b.height - a.width * a.height)[0]
  return box ? [box.left, box.top] : null
})()`) as [number, number]
const pickerBox = () => evalIn(`(() => { const c = document.querySelector('[role=dialog] canvas'); const r = c?.getBoundingClientRect(); return r ? [r.left, r.top] : null })()`) as [number, number]
const cellAt = (col: number, row: number): [number, number] => { const [x, y] = gridBox(); return [Math.round(x + 72 + 150 * col + 75), Math.round(y + 32 + 32 * row + 16)] }
const addFieldAt = (cols: number): [number, number] => { const [x, y] = gridBox(); return [Math.round(x + 72 + 150 * cols + 29), Math.round(y + 16)] }
async function setCell(col: number, row: number, text: string) {
  await clickAt(cellAt(col, row))
  await Bun.sleep(150)
  await type(text)
  await key('Enter')
}

// The window where the whole grid can be reached: dragged by its title bar to the top left of
// the screen, 1240 x 620. (The size through acde:window: an app's window has no edge acdev could
// tell the place of.) A full page load puts the window back where the system opens windows.
async function arrange(where = web) {
  if (!qmpPath) return
  const [ox, oy] = await origin(where)
  if (ox > 24 || oy > 84) {
    const from = [ox + 300, oy - 20], to = [16 + 300, 76 - 20]
    await qmpMove(from[0], from[1]); await Bun.sleep(150)
    await qmpEvents([...qmpAt(from[0], from[1]), { type: 'btn', data: { down: true, button: 'left' } }]); await Bun.sleep(200)
    for (let i = 1; i <= 20; i++) { await qmpMove(from[0] + (to[0] - from[0]) * i / 20, from[1] + (to[1] - from[1]) * i / 20); await Bun.sleep(20) }
    await Bun.sleep(150)
    await qmpEvents([...qmpAt(to[0], to[1]), { type: 'btn', data: { down: false, button: 'left' } }]); await Bun.sleep(300)
    evalIn(`delete window.__qaOrigin; true`, where)
  }
  const [w, h] = evalIn(`[innerWidth, innerHeight]`, where) as [number, number]
  if (w !== 1240 || h !== 620) {
    evalIn(`import('acde:window').then((m) => m.window.setBounds({ width: 1240, height: 620 })).then(() => true)`, where)
    await waitFor('the window 1240 wide', () => evalIn(`innerWidth === 1240`, where), 5000)
    evalIn(`delete window.__qaOrigin; true`, where)
  }
}

async function addField(cols: number, name: string, kind: string, configure?: () => Promise<void>) {
  await clickAt(addFieldAt(cols))
  await fill('css:[role=dialog] input', name)
  if (kind !== 'Single line text') {
    await click(inDialog('Single line text'))
    await type(kind.toLowerCase())
    await click(option(kind))
  }
  await configure?.()
  await click(inDialog('Save'))
}
// The right-hand form ("Add record", or a record that was opened): the control under a field's name.
const control = (field: string) => `js:(() => {
  const region = [...document.querySelectorAll('[role=region]')].find((r) => r.getBoundingClientRect().width > 300 && r.getBoundingClientRect().left < innerWidth && r.querySelector('input'))
  const label = [...region.querySelectorAll('span, label, div')].find((e) => e.children.length === 0 && e.innerText.trim() === ${JSON.stringify(field)})
  for (let el = label; el && el !== region; el = el.parentElement) {
    const found = el.querySelector('input, textarea, button[role=combobox]')
    if (found) return found
  }
})()`

const second = !!process.env.UI_WALK_EMAIL
const email = process.env.UI_WALK_EMAIL ?? `walk${Date.now()}@example.com`
const password = 'Teable-QA-2026'
const csv = process.env.UI_WALK_CSV ?? '/home/tester/Documents/people.csv'
const importVia = process.env.UI_WALK_IMPORT ?? 'dialog'
// The second pass works on the first one's data: the same account, space and base; its tables
// get a 2 after their names.
const S = second ? ' 2' : ''
const ORDERS = `Orders${S}`, CUSTOMERS = `Customers${S}`
console.log(`${second ? 'second pass, on the data of' : 'first pass, as'} ${email}; window ${web}${qmpPath ? ', through the guest\'s mouse and keyboard' : ''}`)

await waitFor('the page', () => evalIn(`document.readyState === 'complete'`), 60000)
slow.length = 0   // the app starting is not a step
// Teable's one-time "Thank you for using Teable" note, on a new installation.
async function dismissNote() {
  await Bun.sleep(1200)
  if (shows('Thank you for using Teable')) { await click(all('[role=dialog] button', 'Close')); await waitFor('the note closed', () => !shows('Thank you for using Teable')) }
}
await dismissNote()

// UI_WALK_FROM=5 (for working on this script): start at the import, on the tables of a run that
// got that far and whose base is still on the page.
if (process.env.UI_WALK_FROM !== '5') {
// ---- 1. sign up, sign out, sign in ------------------------------------------------------------
// The form of the sign-up or sign-in page, by its button. (A new installation shows the sign-up
// form at /, without an address of its own.)
const authForm = () => evalIn(`document.querySelector('#email') && document.querySelector('#password') ? [...document.querySelectorAll('button')].map((b) => b.innerText.trim()).find((t) => t === 'Sign up' || t === 'Sign in') ?? null : null`) as string | null
if (!authForm()) {
  await step('sign out the account that was signed in', async () => { await click(userMenu); await click(menuItem('Sign out')) }, () => authForm())
}
if (!second) {
  await step('sign up', async () => {
    if (authForm() !== 'Sign up') await click(all('a', 'Sign up'))
    await waitFor('the sign-up form', () => authForm() === 'Sign up')
    await fill('css:#email', email)
    await fill('css:#password', password)
    await key('Enter')
  }, () => path().startsWith('/space'))
  await dismissNote()
  await step('sign out', async () => { await click(userMenu); await click(menuItem('Sign out')) }, () => authForm())
}
await step('sign in', async () => {
  if (authForm() !== 'Sign in') await click(all('a', 'Sign in'))
  await waitFor('the sign-in form', () => authForm() === 'Sign in')
  await fill('css:#email', email)
  await fill('css:#password', password)
  await key('Enter')
}, () => !authForm() && !path().startsWith('/auth/') && shows(email.split('@')[0]))
await dismissNote()
await arrange()

// ---- 2. space, base, tables, fields, records, filter and sort ---------------------------------
if (!second) {
  await step('create a space', async () => {
    await click(all('button', 'Create a space'))
    await fill('css:[role=dialog] input', 'Walk Space')
    await click(inDialog('Confirm'))
  }, () => !dialogOpen() && shows('Walk Space'))
  await step('create a base', () => click(all('button', 'Create a project')), () => /^\/base\/[^/]+$/.test(path()))
} else {
  await step('open the first pass\'s base', async () => {
    if (!path().startsWith('/base/')) {
      // With one space the sign-in lands on it; with several, on their list.
      if (!/^\/space\/[^/]+/.test(path())) await click(all('a', 'Walk Space'))
      await click(all('button', 'Enter'))
    }
  }, () => path().startsWith('/base/') && !!evalIn(`document.querySelectorAll('[role=treeitem]').length`))
  await step('the first pass\'s tables are there, with their data', () => click(tableItem('Orders')), () => {
    const names = tables().map((t) => t.name)
    if (!['Orders', 'Customers', 'people'].every((name) => names.includes(name))) return false
    const apple = records('Orders').find((r) => r.Label === 'Apple'), ada = records('Customers').find((r) => r.Label === 'Ada')
    return here()[1] === tableId('Orders') && apple?.Number === 10 && apple?.Total === 20 && ada?.Spent === 34 && records('people').length >= 5
  })
}
async function newTable(name: string) {
  const before = tables().length
  await click(sidebarCreate)
  await click(menuItem('Table'))
  await waitFor('the new table', () => tables().length === before + 1 && /\/table\//.test(path()) && !!gridBox())
  // Its menu button shows while the pointer is on the row.
  const { value: row } = await locate(tableItem('New table'))
  await input([{ type: 'move', x: row.at[0], y: row.at[1] }])
  await click(tableMenu('New table'))
  await click(menuItem('Rename'))
  await key('a', web, ['Control'])
  await type(name)
  await key('Enter')
}
await step(`create the table ${CUSTOMERS}`, () => newTable(CUSTOMERS), () => tables().some((t) => t.name === CUSTOMERS))
await step('type two customers into the grid', async () => {
  await setCell(0, 0, 'Ada')
  await setCell(0, 1, 'Bob')
}, () => { const r = records(); return r[0]?.Label === 'Ada' && r[1]?.Label === 'Bob' })
await step(`create the table ${ORDERS}`, () => newTable(ORDERS), () => tables().some((t) => t.name === ORDERS) && here()[1] === tableId(ORDERS))
await step('add a date field', () => addField(3, 'Due', 'Date'), () => !dialogOpen() && fieldNames().includes('Due'))
await step('type three orders into the grid (text and number)', async () => {
  for (const [row, [label, number]] of [['Apple', '3'], ['Pear', '1'], ['Plum', '7']].entries()) {
    await setCell(0, row, label)
    await setCell(1, row, number)
  }
}, () => { const r = records(); return ['Apple', 'Pear', 'Plum'].every((label, i) => r[i]?.Label === label) && r[2]?.Number === 7 })
await step('add an order with the form (text, number, single select, date)', async () => {
  await click(all('button', 'Add record'))
  await waitFor('the form', panelOpen)
  await click(control('Label')); await type('Kiwi')
  await click(control('Number')); await type('5')
  await click(control('Status')); await click(option('Done'))
  await click(control('Due')); await type('2026-12-09'); await key('Enter'); await key('Escape')
  await click(inPanel('Create'))
}, () => { const kiwi = records().find((r) => r.Label === 'Kiwi'); return !panelOpen() && kiwi?.Number === 5 && kiwi?.Status === 'Done' && /^2026-12-0[89]/.test(kiwi?.Due ?? '') })
await step('filter: Number > 2', async () => {
  await click(all('button', 'Filter'))
  await click(inDialog('Add condition'))
  await click(all('[role=dialog] button[role=combobox]', 'Label'))
  await click(option('Number'))
  await click(all('[role=dialog] button[role=combobox]', '='))
  await click(option('>'))
  await fill('css:[role=dialog] input', '2')
  await Bun.sleep(800)
  await key('Escape')
}, () => shows('Filter (1)') && shows('3 records') && records().map((r) => r.Label).sort().join() === 'Apple,Kiwi,Plum')
await step('sort: Number, largest first', async () => {
  await click(all('button', 'Sort'))
  await click(option('Number'))
  await click(all('[role=dialog] button[role=combobox]', '1 → 9'))
  await click(option('9 → 1'))
  await Bun.sleep(500)
  await key('Escape')
}, () => shows('Sort (1)') && records().map((r) => r.Label).join() === 'Plum,Kiwi,Apple')

// ---- 3. formula, link, rollup; the source changes and they follow -----------------------------
await step('add a formula field: Total = {Number} * 2', () => addField(4, 'Total', 'Formula', async () => {
  await click('css:[role=dialog] code')
  await click('css:[role=dialog] [role=textbox]')
  await type('{Number} * 2')
  await click(inDialog('Confirm'))
  await waitFor('the expression in the field form', () => evalIn(`document.querySelector('[role=dialog] code')?.innerText.includes('Number')`))
}), () => !dialogOpen() && records().map((r) => r.Total).join() === '14,10,6')
await step(`add a link field to ${CUSTOMERS}`, () => addField(5, 'Customer', 'Link to record', async () => {
  await click(all('[role=dialog] button[role=combobox]', 'Select table*'))
  await click(option(CUSTOMERS))
}), () => !dialogOpen() && fieldNames().includes('Customer') && fieldNames(CUSTOMERS).includes(ORDERS))
await step('link Plum and Apple to Ada', async () => {
  for (const row of [0, 2]) {
    await clickAt(cellAt(5, row))
    await key('Enter')
    const { value: [x, y] } = await waitFor('the list of records to link', pickerBox, 8000)
    await Bun.sleep(700)
    await clickAt([Math.round(x + 160), Math.round(y + 32 + 16)])
    await waitFor('the link', () => records()[row]?.Customer?.title === 'Ada', 8000)
    // The list stays open for more: a click beside it closes it.
    await clickAt([700, 12])
    await waitFor('the list closed', () => !dialogOpen())
  }
}, () => records().map((r) => r.Customer?.title ?? '-').join() === 'Ada,-,Ada')
await step(`in ${CUSTOMERS}, add a rollup field: Spent = SUM of the linked orders' Total`, async () => {
  await click(tableItem(CUSTOMERS))
  await waitFor(CUSTOMERS, () => here()[1] === tableId(CUSTOMERS) && !!gridBox())
  await Bun.sleep(800)
  await addField(4, 'Spent', 'Rollup', async () => {
    await click(all('[role=dialog] button[role=combobox]', 'Select a field*'))
    await click(option(ORDERS))
    await click(all('[role=dialog] button[role=combobox]', 'Select a field*'))
    await click(option('Total'))
    // The function is below the fold of the form.
    const { value } = await locate(all('[role=dialog] button[role=combobox]', 'Total'))
    await wheel(value.at, 300)
    await click(all('[role=dialog] button[role=combobox]', 'Select a rollup function'))
    await click(option('SUM*'))
  })
}, () => !dialogOpen() && records().find((r) => r.Label === 'Ada')?.Spent === 20)
await step('change a source number (Apple: 3 to 10): the formula and the rollup follow', async () => {
  await click(tableItem(ORDERS))
  await waitFor(ORDERS, () => here()[1] === tableId(ORDERS) && !!gridBox())
  await Bun.sleep(800)
  await setCell(1, 2, '10')
}, () => {
  const apple = records().find((r) => r.Label === 'Apple')
  return apple?.Number === 10 && apple?.Total === 20 && records(CUSTOMERS).find((r) => r.Label === 'Ada')?.Spent === 34
})

}

// ---- 5. import a CSV file, a kanban board stacked by its select field ---------------------------
let people = ''
await step(`import a CSV file as a new table (${{ list: 'Teable\'s own list of the shared folders', open: 'opened with Teable' }[importVia] ?? 'the system\'s file dialog'})`, async () => {
  const before = tables().length
  if (importVia === 'list') {
    await key('f', web, ['Control', 'Shift'])
    await click('css:#acde-files [data-root="documents"]')
    await click(`css:#acde-files [data-file="${csv.replace(/^.*\//, '')}"]`)
  } else if (importVia === 'open') {
    // (acdev 1.2.3 prints "answered with null" and exits 1 though the file is opened)
    Bun.spawnSync([acdev, 'open', 'teable', csv, ...session])
  } else {
    await click(sidebarCreate)
    await click(menuItem('CSV file'))
    await click('css:[role=dialog] [role=tabpanel] button')
    // The system's own file dialog (GTK): Ctrl+L takes a path.
    await Bun.sleep(2500)
    await key('l', web, ['Control'])
    await Bun.sleep(600)
    await type(csv)
    await Bun.sleep(700)
    await key('Enter')
    await locate(inDialog('Import'), { timeout: 15000 })
    await click(inDialog('Import'))
    await Bun.sleep(700)
    if (shows('Confirm and continue')) await click(all('button', 'Confirm and continue'))
  }
  await waitFor('the imported table', () => tables().length === before + 1, 20000)
  people = tables().at(-1)!.name
}, () => !dialogOpen() && here()[1] === tableId(people) && records().map((r) => `${r.Name}/${r.Score}/${r.Team}`).join() === 'Alice/90/Red,Bob/75/Blue,Carol/82/Red,Dan/60/Green', 40000)
// Teable imports a column as text, number, date or checkbox, whatever the preview's type list
// offers; a select is made of it afterwards, as in Teable anywhere.
const fieldTypes = () => (get(`/api/table/${here()[1]}/field`) as any[]).map((f) => `${f.name}:${f.type}${f.options?.choices ? `:${f.options.choices.map((c: any) => c.name).sort()}` : ''}`).join(' ')
await step('make the Team column a single select (the column\'s menu, Edit field)', async () => {
  await Bun.sleep(800)
  const [x, y] = cellAt(2, 0)
  await clickAt([x, y - 32], web, 'right')
  await click(option('Edit field'))
  await click(inDialog('Single line text'))
  await type('single select')
  await click(option('Single select'))
  await click(inDialog('Save'))
  await click(inDialog('Confirm'))
}, () => !dialogOpen() && fieldTypes().includes('Team:singleSelect:Blue,Green,Red') && records().map((r) => r.Team).join() === 'Red,Blue,Red,Green')
const stacks = () => evalIn(`(() => {
  const text = document.body.innerText.replace(/\\s+/g, ' ')
  return ['Blue', 'Green', 'Red'].map((s) => s + ':' + ((new RegExp(s + ' (\\\\d+) ').exec(text) || [])[1] ?? '?')).join()
})()`) as string
await step('add a kanban view stacked by Team', async () => {
  // Teable's note about the field lies over the view tabs for a few seconds.
  await waitFor('the note about the field gone', () => !shows('Field has been updated'))
  // The + after the view tabs.
  await click(`js:(() => {
    const tab = [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Grid' && b.getBoundingClientRect().top < 50)
    const edge = tab.getBoundingClientRect().right
    return [...document.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(); return !b.innerText.trim() && r.top < 50 && r.left >= edge - 12 && r.left < edge + 40 })
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
  })()`)
  await click(all('[role=dialog] button', 'Kanban view'))
  await click(inDialog('Team'))
  await click(inDialog('Done'))
}, () => !dialogOpen() && shows('Stacked by Team') && stacks() === 'Blue:1,Green:1,Red:2' && ['Alice', 'Bob', 'Carol', 'Dan'].every((name) => shows(name)))

// ---- 4. the same table in two windows, in step ------------------------------------------------
const first = web
let other = ''
await step('open a second window (Ctrl+N) and go to the same board in it', async () => {
  const before = teableWindows()
  await clickAt([700, 12])   // the window has the keyboard
  await key('n', web, ['Control'])
  other = (await waitFor('the second window', () => teableWindows().find((w) => !before.includes(w)), 30000)).value
  web = other
  await waitFor('its page', () => evalIn(`document.readyState === 'complete'`) && !path().startsWith('/auth/') && shows('Untitled project'), 30000)
  await Bun.sleep(1000)
  // It opens where the system puts new windows, part of it past the screen's edge.
  await arrange(other)
  await click(leaf('Untitled project'))
  await click(tableItem(people), { timeout: 30000 })
  await click(all('button', 'Kanban'), { timeout: 30000 })
}, () => web === other && shows('Stacked by Team') && shows('Bob'), 60000)
evalIn(`window.__qaMarker = 'kept'; true`, first)
await step('rename a card in the second window: the first window shows it', async () => {
  await click(leaf('Bob'))
  await waitFor('the record', panelOpen)
  await fill(control('Name'), `Bobby${S.trim()}`)
  await key('Tab')
}, () => shows(`Bobby${S.trim()}`, first))
await step('add a record in the second window: the first window shows it in its stack', async () => {
  await key('Escape')
  await waitFor('the record closed', () => !panelOpen(), 5000)
  await click(all('button', 'Add record'))
  await waitFor('the form', panelOpen)
  await click(control('Name')); await type('Eve')
  await click(control('Team')); await click(option('Blue'))
  await click(inPanel('Create'))
}, () => shows('Eve', first) && /Blue 2 /.test(pageText(first).replace(/\s+/g, ' ')))
await step('the first window was not reloaded; close the second window (Ctrl+W)', async () => {
  await clickAt([700, 12])
  await key('w', web, ['Control'])
  await waitFor('one window', () => !teableWindows().includes(other), 15000)
  web = first
}, () => evalIn(`window.__qaMarker`, first) === 'kept')

console.log(failures ? `\n${failures} step(s) failed` : `\nall ${stepNo} steps passed; nothing the page was asked for took more than ${SLOW_MS / 1000} s to show`)
if (!second) console.log(`second pass: UI_WALK_EMAIL=${email} bun e2e/ui-walk.ts`)
process.exit(failures ? 1 : 0)
