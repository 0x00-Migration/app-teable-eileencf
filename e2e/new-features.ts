// What the Dopame OS version adds to Teable (README "新功能"; the code is images/acde.js, patch
// 0002): a file opened with Teable becomes a table, a table from the clipboard, the view copied as
// Markdown, links to a table, a table from a file picked in Teable's own list of the shared folders.
//
//   ACDEV_SESSION=vm TEABLE_TEST_CSV=/home/tester/Documents/people.csv bun e2e/new-features.ts
//
// For the installed app on the screen of acdev vm, a Teable window open. TEABLE_TEST_CSV is a CSV
// file in the guest (first line the column names); without it the file checks are skipped, and the
// one of Teable's own list wants it right in the Documents folder. The
// script works in the window's page through acdev eval: it signs up an account when nobody is
// signed in, and calls the same functions the Table menu's items call.
const acdev = Bun.which('acdev') ?? `${process.env.HOME}/.acdev/bin/acdev`
const session = process.env.ACDEV_SESSION ? ['--session', process.env.ACDEV_SESSION] : []
const csvFile = process.env.TEABLE_TEST_CSV

const run = (...args: string[]) => Bun.spawnSync([acdev, ...args, ...session], { stderr: 'pipe' })
// The app's windows that show Teable (not the one that hosts the engine), and the one this
// script works in: the first of them when it started.
const webs = () => run('webs').stdout.toString().split('\n')
  .filter((line) => /^teable(#\d+)?\s+app\s+teable\s/.test(line) && !/background service|后台服务/.test(line))
  .map((line) => line.split(/\s+/)[0])
let mine: string | undefined
const web = () => (mine ??= webs()[0] ?? 'teable')
// A file or link the system hands over shows in this window when it is in front, else in a new
// window (which comes up in front): the first window for which `test` holds.
const whichWindow = (test: string) => webs().find((name) => { try { return inWindow(test, name) === true } catch { return false } })
function inWindow(code: string, where = web()): any {
  const done = run('eval', where, code)
  if (done.exitCode !== 0) throw new Error(`acdev eval: ${done.stderr.toString()}`)
  return JSON.parse(done.stdout.toString())
}
async function until<T>(what: string, read: () => T | undefined | false, timeoutMs = 30000): Promise<T> {
  for (const start = Date.now(); Date.now() - start < timeoutMs; await Bun.sleep(500)) {
    try { const value = read(); if (value) return value } catch {}
  }
  throw new Error(`never happened: ${what}`)
}
let failures = 0
function check(what: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ` (${detail})` : ''}`)
  if (!ok) failures++
}
const api = (method: string, path: string, body?: unknown) => inWindow(`fetch('/api${path}', { method: '${method}',
  ${body === undefined ? '' : `headers: { 'content-type': 'application/json' }, body: JSON.stringify(${JSON.stringify(body)}),`}
}).then(async (r) => { if (!r.ok) throw new Error(r.status + ' ' + await r.text()); const t = await r.text(); return t ? JSON.parse(t) : null })`)
const rowsOf = (tableId: string) => (api('GET', `/table/${tableId}/record?fieldKeyType=name`).records as any[]).map((r) => r.fields)
// The table the window shows now.
const shown = () => inWindow(`location.pathname`).match(/\/table\/(tbl\w+)/)?.[1] as string | undefined
const feature = (call: string) => inWindow(`window.__teableDopame.${call}.then((r) => r ?? null)`)
const clipboard = () => inWindow(`navigator.clipboard.readText()`) as string
const notice = () => inWindow(`document.getElementById('acde-notice')?.textContent ?? ''`) as string

await until('a Teable window with the new features', () => inWindow(`typeof window.__teableDopame === 'object'`), 60000)
if (inWindow(`fetch('/api/auth/user').then((r) => r.status)`) === 401) {
  const made = run('action', 'teable', 'sign_up', JSON.stringify({ email: `qa+new${Date.now()}@example.com`, password: 'Teable-QA-2026' }))
  if (made.exitCode !== 0) throw new Error(`sign_up: ${made.stderr.toString()}`)
  await until('signed in', () => inWindow(`fetch('/api/auth/user').then((r) => r.status)`) === 200)
}

// A table to copy from: a comma, a quote, a bar and a line break in the cells.
const sourceName = `Source ${Date.now() % 100000}`
const source = JSON.parse(run('action', 'teable', 'create_table', JSON.stringify({
  name: sourceName,
  fields: [{ name: 'Name' }, { name: 'Score', type: 'number' }, { name: 'Note', type: 'longText' }],
  records: [{ Name: 'Alice', Score: 90, Note: 'red, team' }, { Name: 'Bob', Score: 75.5, Note: 'says "hi" | waves' }, { Name: 'Carol', Score: 82, Note: 'two\nlines' }],
})).stdout.toString())
check('a table to copy from', source.ok === true, source.error?.message)
// With several Teable windows open the action is done by one of them: the script goes on there.
mine = await until('the source table shown in a window', () => whichWindow(`document.title.startsWith(${JSON.stringify(sourceName)})`))
const sourceId = shown() as string
const sourceRows = rowsOf(sourceId)

// 3. Copy View as Markdown
const copied = feature('copyViewAsMarkdown()')
const markdown = clipboard()
check('Markdown: 3 rows × 3 columns copied', copied?.rows === 3 && copied?.columns === 3, JSON.stringify(copied))
check('Markdown: header, rule and a row a record', markdown.split('\n').filter(Boolean).length === 5 && markdown.startsWith('| Name | Score | Note |\n| --- | ---: | --- |'), markdown.split('\n')[0])
check('Markdown: bars and line breaks in cells escaped', markdown.includes('says "hi" \\| waves') && markdown.includes('two<br>lines'))

// 2. New Table from Clipboard: the Markdown just copied comes back as the same rows
const made = feature('newTableFromClipboard()')
const madeId = await until('the new table shown', () => { const id = shown(); return id !== sourceId && id })
check('clipboard (Markdown table): a new table with the 3 rows', made?.rows === 3, notice())
check('clipboard (Markdown table): same cells as the source',
  JSON.stringify(rowsOf(madeId).map((r) => [r.Name, r.Score, r.Note])) === JSON.stringify(sourceRows.map((r) => [r.Name, r.Score, r.Note])), JSON.stringify(rowsOf(madeId)))
// cells as a spreadsheet copies them: tabs between cells
inWindow(`navigator.clipboard.writeText('Item\\tPrice\\tNote\\nTea, green\\t12.5\\tsays "hi"\\nCoffee\\t30\\t\\n').then(() => true)`)
feature('newTableFromClipboard()')
const tabsId = await until('the table from tabs shown', () => { const id = shown(); return id !== madeId && id })
const tabs = rowsOf(tabsId)
check('clipboard (cells with tabs): 2 rows, the comma and the quotes kept',
  tabs.length === 2 && tabs[0].Item === 'Tea, green' && tabs[0].Price === 12.5 && tabs[0].Note === 'says "hi"' && tabs[1].Item === 'Coffee', JSON.stringify(tabs))
inWindow(`navigator.clipboard.writeText('one line').then(() => true)`)
feature('newTableFromClipboard()')
check('clipboard without a table: said so, no table made', /clipboard|剪贴板/.test(notice()) && shown() === tabsId, notice())

// 4. links
const link = feature('copyLink()') as string
check('link: teable://open/base/…/table/… on the clipboard', /^teable:\/\/open\/base\/\w+\/table\/tbl\w+/.test(link) && clipboard() === link, link)
inWindow(`window.next.router.push('/space').then(() => true)`)
await until('the space page', () => !shown())
// the system hands the link to Teable (as it does for a link opened in another app)
let handed = true
try { inWindow(`import('acde:open').then((m) => m.open({ kind: 'open-link', url: ${JSON.stringify(link)} })).then(() => true)`, 'desktop') } catch { handed = false }
if (!handed) feature(`openLink(${JSON.stringify(link)})`)
const linked = await until('the linked table in a window', () => whichWindow(`location.pathname.includes('/table/${tabsId}')`)).catch(() => undefined)
check(`link: ${handed ? 'opened by the system' : 'opened (no desktop here: by the page itself)'}, the table shows`, linked !== undefined,
  linked === web() ? 'in this window' : `in a new window, ${linked}`)
feature(`openLink('teable://open/../../admin')`)
check('link: one that is not a table is refused', /teable/i.test(notice()) && shown() === tabsId, notice())

// 1. a file opened with Teable
if (csvFile) {
  const name = csvFile.replace(/^.*\//, '').replace(/\.[^.]+$/, '')
  const count = () => (api('GET', `/base/${inWindow(`location.pathname`).match(/\/base\/(\w+)/)[1]}/table`) as any[]).filter((t) => t.name === name).length
  const before = count()
  run('open', 'teable', csvFile) // (acdev 1.2.3 prints "answered with null" and exits 1 though the file is opened)
  const imported = `/Imported|已导入/.test(document.getElementById('acde-notice')?.textContent ?? '') && document.title.startsWith(${JSON.stringify(name)})`
  const fileWeb = await until('the imported table shown in a window', () => whichWindow(imported))
  const fileId = inWindow(`location.pathname`, fileWeb).match(/\/table\/(tbl\w+)/)[1]
  check('file: one new table, named after the file, with rows', count() === before + 1 && rowsOf(fileId).length > 0,
    `${rowsOf(fileId).length} rows, ${fileWeb === web() ? 'in this window' : `in a new window, ${fileWeb}`}`)
  // A full page load makes a window anew and the system delivers the file again: not imported
  // twice, neither by the window that shows it nor by one that passed it on.
  for (const name of webs()) inWindow(`setTimeout(() => location.reload(), 200), true`, name)
  await Bun.sleep(3000)
  for (const name of webs()) await until('the page back', () => inWindow(`typeof window.__teableDopame === 'object'`, name), 60000)
  await Bun.sleep(6000)
  check('file: still one after the windows reload', count() === before + 1, `${count() - before} new`)
} else {
  console.log('skip file: set TEABLE_TEST_CSV to a CSV file (in the guest for ACDEV_SESSION=vm)')
}

// 5. a table from a file picked in Teable's own list (Table > New Table from File): the clicks
// are made in the page; e2e/ui-walk.ts with UI_WALK_IMPORT=list makes them with the mouse.
if (csvFile && /\/Documents\/[^/]+$/.test(csvFile)) {
  const file = csvFile.replace(/^.*\//, '')
  const baseId = (api('GET', '/base/access/all') as any[])[0].id
  const count = () => (api('GET', `/base/${baseId}/table`) as any[]).filter((t) => t.name === file.replace(/\.[^.]+$/, '')).length
  const before = count()
  const ask = () => inWindow(`(window.__picked = undefined, window.__teableDopame.newTableFromFile().then((r) => { window.__picked = r ?? 'nothing' }), true)`)
  const inList = (selector: string) => `document.querySelector('#acde-files ${selector}')`
  ask()
  await until('the list', () => inWindow(`!!${inList('[data-root="documents"]')}`))
  inWindow(`(${inList('[data-root="documents"]')}.click(), true)`)
  await until('the file in the list', () => inWindow(`!!${inList(`[data-file=${JSON.stringify(file)}]`)}`))
  const listed = inWindow(`[...document.querySelectorAll('#acde-files [data-file]')].map((e) => e.dataset.file)`) as string[]
  check('list: Documents is listed, table files only', listed.includes(file) && listed.every((name) => /\.(csv|tsv|tab|xlsx|xls)$/i.test(name)), listed.join(', '))
  inWindow(`(${inList(`[data-file=${JSON.stringify(file)}]`)}.click(), true)`)
  const picked = await until('the picked file imported', () => inWindow(`window.__picked ?? null`), 60000)
  check('list: the picked file is one new table, shown, with rows', count() === before + 1 && picked.rows > 0 && rowsOf(shown()!).length === picked.rows && !inWindow(`!!document.getElementById('acde-files')`),
    `table ${picked.table}, ${picked.rows} rows`)
  ask()
  await until('the list again', () => inWindow(`!!${inList('[data-cancel]')}`))
  inWindow(`(${inList('[data-cancel]')}.click(), true)`)
  const closed = await until('the list closed', () => inWindow(`window.__picked ?? null`))
  check('list: Cancel makes no table', closed === 'nothing' && count() === before + 1 && !inWindow(`!!document.getElementById('acde-files')`))
} else {
  console.log('skip list: set TEABLE_TEST_CSV to a CSV file right in the Documents folder')
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
process.exit(failures ? 1 : 0)
