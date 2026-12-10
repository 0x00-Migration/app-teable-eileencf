// Backend entry of Teable on Dopame OS.
//
// Teable needs PostgreSQL and Redis. Both ship with the app and run as child processes, reachable
// only through socket files in a private directory (no TCP); their data lives in the app's data
// directory. Then the database is migrated and Teable's own NestJS backend (which serves the
// Next.js front end too) is loaded and listens on PORT.
//
// Under acde (ACDE_APP_ID set) this runs as two processes:
//   front   the backend acde starts. It listens on PORT, which acde turns into the channel or socket
//           the app's windows talk to, and passes every connection on, byte for byte, to the engine.
//   engine  Teable, PostgreSQL and Redis, started by the front in a process group of its own.
//           Teable listens on PORT over TCP inside the app's own network (the sandbox has a
//           loopback of its own, so Teable's requests to itself on localhost:PORT reach it
//           directly); the fronts reach it through a socket file in the data directory, which
//           the engine passes on to PORT (every window opened as a new window has a sandbox and a
//           front of its own; all of them share the one engine).
// Two windows, two sandboxes. Dopame OS gives each window's sandbox (the window, its backend and
// whatever the backend starts) 1 GiB of memory, and nothing in the manifest raises that. The engine
// takes 600-700 MB and a window showing Teable 130-280 MB: in one sandbox they ran into the limit
// (measured on acdes 0.1.0.r461 and 0.2.1: slowed down to a standstill, then killed, once a second
// window was in use). So the window that starts the engine does not show Teable. It shows a small
// page ("Starting Teable…"), opens Teable in a new window once the engine is ready (a sandbox of
// its own, whose front reaches the engine through the data directory) and minimizes itself; it closes
// when the engine has stopped, half a minute after the last Teable window went. Where no second
// window can be opened (acdev dev, a browser, TEABLE_WINDOWS=one) Teable shows in the one window.
//
// The Dopame OS of 2026-12-03 restarts the backend on every page load of the window, although the
// app asks for one backend for its lifetime: Teable would take 7 s to start again each time (and a
// minute on the first start, while the window gives up after about 10 s). The front starts in a
// fraction of a second and finds the engine still running. The engine stops itself once no
// window's front has been running for 30 s (and goes with its sandbox when that is closed).
// Without ACDE_APP_ID (run by hand) everything runs in this one process.
//
// Paths are relative to the backend's root: the project in development, backend/ in the package
// (acdev build puts this file at backend/src/server.js and copies backend.files to the same paths).
// They can be overridden when running this file by hand (see README):
//   TEABLE_ROOT       Teable's built monorepo (default: <root>/teable/<platform>, see scripts/build-teable.sh)
//   TEABLE_PG_DIR     a PostgreSQL install with bin/ lib/ share/ (default: <root>/vendor/<platform>/postgresql)
//   TEABLE_REDIS_BIN  redis-server (default: <root>/vendor/<platform>/redis-server)
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, statSync, statfsSync,
  readdirSync, symlinkSync, truncateSync, unlinkSync, writeFileSync,
} from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import pg from 'pg'
import { migrate } from './backend/migrate'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const platform = `${process.platform}-${process.arch}`
const log = (line: string) => console.log(`[teable-host] ${line}`)
const appData = dataDirectory()
// The socket files of PostgreSQL, Redis and the engine. Not in the app's socket directory
// (ACDE_APP_SOCKETS): the Dopame OS of 2026-12-03 empties that each time it starts the backend, which
// would cut the running engine off from its database. In the temporary directory instead (the
// sandbox's own), named after the data directory so two data directories never share one.
const sockets = join(tmpdir(), `teable-${createHash('sha256').update(appData).digest('hex').slice(0, 12)}`)
const teableRoot = process.env.TEABLE_ROOT ?? join(root, 'teable', platform)
const pgDir = process.env.TEABLE_PG_DIR ?? join(root, 'vendor', platform, 'postgresql')
const redisBin = process.env.TEABLE_REDIS_BIN ?? join(root, 'vendor', platform, 'redis-server')
const port = Number(process.env.PORT ?? 3000)
const DB = 'teable'
const DB_USER = 'teable'

const children: ChildProcess[] = []

/**
 * Where the database, Redis, the uploads and the secret key live.
 *
 * Normally ACDE_APP_DATA. But the Dopame OS of 2026-12-03 (acdes 0.1.0.r461) runs the backend in
 * a sandbox whose home directory is a tmpfs, and binds only the package, the app's cache and the
 * app's web storage directory from disk: ACDE_APP_DATA is then in memory. Everything written there
 * is gone when the app closes, and counts against the app's 1 GiB memory limit (PostgreSQL alone
 * outgrows it on the first start). So when ACDE_APP_DATA is on a tmpfs, the data goes to the app's
 * storage directory, which is on disk. A directory that already holds a database wins either way,
 * so a later Dopame that binds ACDE_APP_DATA does not start over with an empty Teable.
 */
function dataDirectory() {
  const given = process.env.ACDE_APP_DATA
  if (!given) return join(root, '.dev', 'appdata')
  const home = process.env.HOME
  const id = process.env.ACDE_APP_ID
  const fallbacks = home && id ? [join(home, '.local/share/acde/storage', `app-${id}`, 'backend-data')] : []
  const hasDatabase = (dir: string) => existsSync(join(dir, 'postgres', 'PG_VERSION'))
  const onTmpfs = (dir: string) => {
    let path = dir
    while (!existsSync(path)) path = dirname(path)
    return statfsSync(path).type === 0x01021994
  }
  const usable = (dir: string) => {
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      return !onTmpfs(dir)
    } catch {
      return false
    }
  }
  const chosen =
    [given, ...fallbacks].find(hasDatabase) ??
    [given, ...fallbacks].find(usable) ??
    given
  if (chosen !== given) log(`data in ${chosen}: ${given} is not on disk (it is a tmpfs in this sandbox)`)
  else if (onTmpfs(given)) log(`warning: ${given} is a tmpfs and no other place is on disk: the data will not be kept`)
  return chosen
}

function ensureDir(path: string, mode = 0o700) {
  mkdirSync(path, { recursive: true, mode })
  return path
}

function run(command: string, args: string[], what: string) {
  const result = spawnSync(command, args, { encoding: 'utf8', env: pgEnv() })
  if (result.status !== 0) {
    throw new Error(`${what} failed (${result.status ?? result.signal}): ${result.stderr || result.stdout || result.error}`)
  }
}

/**
 * Dopame OS built on NixOS (the 26.11 images, acdes 0.2.1-ces.9): in the app's sandbox /lib64 is a
 * link to usr/lib64, which is not there, so no program built the usual way starts: its loader is
 * /lib64/ld-linux-x86-64.so.2, and spawning it fails with ENOENT (the bundled PostgreSQL and Redis).
 * And the libraries such programs expect of any Linux system (libstdc++.so.6, libgcc_s.so.1 …) are
 * in no place the loader looks: Teable's native modules (sharp) do not load.
 * The system keeps a loader and those libraries for programs not built for it (nix-ld) in
 * SYSTEM_LIBS, which is in the sandbox, and the sandbox's root directory is the app's own (a tmpfs
 * it may write). So: systemLibraries() says whether this is such a system, ensureLoader() puts the
 * loader where programs look for it, and the engine is started with SYSTEM_LIBS on its library path.
 * Prisma, last, decides which of its query engines to load from the OpenSSL it finds in the usual
 * directories; it finds none there, assumes OpenSSL 1.1 and asks for an engine the package does not
 * have. The engine is told which file to load (prismaEngine): the one built with Teable, for
 * OpenSSL 3, which SYSTEM_LIBS has.
 */
const SYSTEM_LIBS = '/run/current-system/sw/share/nix-ld/lib'
const LOADER = '/lib64/ld-linux-x86-64.so.2'

function systemLibraries() {
  if (process.platform !== 'linux' || process.arch !== 'x64' || !existsSync(join(SYSTEM_LIBS, 'ld.so'))) return
  // Also when the system itself provides /lib64/ld-linux-x86-64.so.2 (a nix-ld link): that serves programs
  // started from disk, but what Bun loads into this process (Prisma's engine, sharp) still needs SYSTEM_LIBS on
  // the library path, and Prisma still needs to be told its engine. ensureLoader() leaves an existing loader alone.
  return SYSTEM_LIBS
}

// Where that engine is depends on where the package was built. Built on Debian (CI, Docker), Prisma
// puts it with its engines package. Built on such a system itself (the README's "从源码打包" on the
// image of 2026-12-08), Prisma finds no OpenSSL at build time either and fetches the OpenSSL 1.1
// engine into that place; the one for OpenSSL 3 is then only with the client generated from Teable's
// main schema, which names it, and with Prisma's command-line tool. Without it Teable did not start
// there ("Prisma cannot find the required `libssl` system library").
function prismaEngine() {
  const packages = join(teableRoot, 'node_modules/.pnpm')
  if (!existsSync(packages)) return
  const engine = 'libquery_engine-debian-openssl-3.0.x.so.node'
  const places = [
    ['@prisma+engines@', 'node_modules/@prisma/engines'],
    ['@prisma+client@', 'node_modules/.prisma/client'],
    ['prisma@', 'node_modules/prisma'],
  ]
  const names = readdirSync(packages)
  for (const [start, inside] of places) {
    for (const name of names) {
      const file = name.startsWith(start) && join(packages, name, inside, engine)
      if (file && existsSync(file)) return file
    }
  }
}

function ensureLoader() {
  const libs = systemLibraries()
  if (!libs || existsSync(LOADER)) return
  try {
    if (lstatSync('/lib64', { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync('/lib64')
    mkdirSync('/lib64', { recursive: true })
    symlinkSync(join(libs, 'ld.so'), LOADER)
    log(`no loader at ${LOADER} in this sandbox: linked it to the system's (${join(libs, 'ld.so')})`)
  } catch (error) {
    log(`no loader at ${LOADER}, and it could not be put there (${error}): the bundled PostgreSQL and Redis will not start`)
  }
}

function pgEnv() {
  // The PostgreSQL build looks for its libraries and share files relative to its own bin/, so
  // only the locale needs pinning: initdb refuses a locale the system lacks. The system's
  // libraries the engine was given (see systemLibraries) are not for them: they bring their own.
  const env: NodeJS.ProcessEnv = { ...process.env, LC_ALL: 'C', LANG: 'C' }
  if (env.TEABLE_SYSTEM_LIBS) {
    const rest = (env.LD_LIBRARY_PATH ?? '').split(':').filter((dir) => dir && dir !== env.TEABLE_SYSTEM_LIBS)
    if (rest.length) env.LD_LIBRARY_PATH = rest.join(':')
    else delete env.LD_LIBRARY_PATH
  }
  return env
}

function start(command: string, args: string[], name: string) {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], env: pgEnv() })
  const forward = (chunk: Buffer) => {
    for (const line of chunk.toString().split('\n')) if (line.trim()) console.log(`[${name}] ${line}`)
  }
  child.stdout?.on('data', forward)
  child.stderr?.on('data', forward)
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`[teable-host] ${name} exited (${code ?? signal}); stopping`)
      // A moment for its last lines (the reason) to come through.
      setTimeout(() => process.exit(1), 200)
    }
  })
  children.push(child)
  return child
}

async function waitFor(what: string, check: () => Promise<boolean>, seconds = 60) {
  const until = Date.now() + seconds * 1000
  while (Date.now() < until) {
    if (await check().catch(() => false)) return
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`${what} did not come up within ${seconds} s`)
}

/** A secret made once per installation and kept in the data directory. */
function secretKey() {
  const file = join(appData, 'secret-key')
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 })
  return readFileSync(file, 'utf8').trim()
}

/** The command line of a running process, '' when there is none (or not on Linux). */
function commandLine(pid: number) {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8')
  } catch {
    return ''
  }
}

/** Stops a server left running by an engine that is gone, and waits until it has. */
async function stopLeftover(pid: number, name: string, signal: NodeJS.Signals) {
  log(`stopping the ${name} of an engine that is gone (process ${pid})`)
  try {
    process.kill(pid, signal)
  } catch {}
  const gone = () => Promise.resolve(commandLine(pid) === '')
  await waitFor(`${name} to stop`, gone, 30).catch(() => {
    process.kill(pid, 'SIGKILL')
    return waitFor(`${name} to stop`, gone, 5)
  })
}

/**
 * Deals with a PostgreSQL lock file (postmaster.pid) left behind.
 *
 * Dopame OS closes an app by ending its sandbox, which kills PostgreSQL without a shutdown, so its
 * lock file stays. In the next sandbox process numbers start again from 1, and the number in the
 * file often belongs to another process (a thread of the app's window): PostgreSQL then takes the
 * database for running and refuses to start. So the file goes unless the process it names is a
 * PostgreSQL on this data directory. That one, too, is left over: only one engine runs at a time
 * (engineSocket), so it belongs to an engine that was killed (the system kills the largest process
 * of an app that runs out of memory, and that is the engine, not its servers). It is shut down.
 */
async function clearStaleLock(data: string) {
  const lock = join(data, 'postmaster.pid')
  if (process.platform !== 'linux' || !existsSync(lock)) return
  const pid = Number(readFileSync(lock, 'utf8').split('\n')[0])
  const command = commandLine(pid)
  if (command.includes('postgres') && command.includes(data)) return stopLeftover(pid, 'PostgreSQL', 'SIGINT')
  log(`removing PostgreSQL's lock file: process ${pid} is not this database's server (the app was closed without a shutdown)`)
  unlinkSync(lock)
}

async function startPostgres() {
  const data = join(appData, 'postgres')
  if (!existsSync(join(data, 'PG_VERSION'))) {
    log('first start: initdb')
    ensureDir(data)
    run(join(pgDir, 'bin', 'initdb'), ['-D', data, '-U', DB_USER, '--auth=trust', '-E', 'UTF8', '--locale=C'], 'initdb')
  }
  await clearStaleLock(data)
  // No TCP at all: only the socket file in the app's private socket directory.
  start(join(pgDir, 'bin', 'postgres'), [
    '-D', data,
    '-c', "listen_addresses=",
    '-c', `unix_socket_directories=${sockets}`,
    '-c', 'unix_socket_permissions=0700',
    '-c', 'max_connections=60',
    // The whole app (window, backend, PostgreSQL, Redis) has 1 GiB on Dopame OS; the default 128 MB
    // of shared buffers is more than one person's tables need.
    '-c', 'shared_buffers=32MB',
  ], 'postgres')
  const admin = () => new pg.Client({ host: sockets, user: DB_USER, database: 'postgres' })
  await waitFor('PostgreSQL', async () => {
    // The server's own word that it takes connections (line 8 of postmaster.pid, what pg_ctl
    // reads). One tried before that is refused and logged as FATAL: a dozen such lines in the log
    // while a database that was killed with the app's sandbox recovers.
    if (readFileSync(join(data, 'postmaster.pid'), 'utf8').split('\n')[7]?.trim() !== 'ready') return false
    const client = admin()
    await client.connect()
    await client.end()
    return true
  })
  const client = admin()
  await client.connect()
  const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB])
  if (exists.rowCount === 0) {
    log(`creating database ${DB}`)
    await client.query(`CREATE DATABASE ${DB}`)
  }
  await client.end()
}

async function startRedis() {
  const data = ensureDir(join(appData, 'redis'))
  const socket = join(sockets, 'redis.sock')
  // A Redis left over from an engine that was killed (see clearStaleLock).
  const pidFile = join(sockets, 'redis.pid')
  if (existsSync(pidFile)) {
    const pid = Number(readFileSync(pidFile, 'utf8'))
    if (commandLine(pid).includes(socket)) await stopLeftover(pid, 'Redis', 'SIGTERM')
  }
  // Where the system's loader for such programs is nix-ld (the Dopame image of 2026-12-08), Redis crashes
  // as it starts in the app's sandbox: SIGSEGV in spt_copyenv, where it rewrites its environment to make
  // room for a process title. It does so whenever neither LD_LIBRARY_PATH nor NIX_LD_LIBRARY_PATH is in
  // the environment, and the sandbox has neither. Started through the loader nix-ld hands over to, nix-ld
  // is not in the way; that is the loader ensureLoader() links on the images that have none, so Redis
  // starts the same way on both.
  const libs = systemLibraries()
  start(libs ? join(libs, 'ld.so') : redisBin, [
    ...(libs ? [redisBin] : []),
    '--port', '0',
    '--unixsocket', socket,
    '--unixsocketperm', '700',
    '--dir', data,
    '--pidfile', pidFile,
    '--appendonly', 'yes',
    // always: the app's sandbox goes with a SIGKILL, so nothing may wait in memory.
    '--appendfsync', 'always',
    '--save', '60 1',
  ], 'redis')
  await waitFor('Redis', async () => existsSync(socket))
  return socket
}

async function migrateDatabase() {
  const client = new pg.Client({ host: sockets, user: DB_USER, database: DB })
  await client.connect()
  try {
    const result = await migrate(client, [
      { label: 'meta', dir: join(teableRoot, 'packages/db-main-prisma/prisma/postgres/migrations') },
      { label: 'data', dir: join(teableRoot, 'packages/db-data-prisma/prisma/migrations') },
    ], log)
    log(`migrations: ${result.applied.length} applied, ${result.skipped} already there`)
  } finally {
    await client.end()
  }
}

function link(path: string, target: string) {
  const current = lstatSync(path, { throwIfNoEntry: false })
  if (current?.isSymbolicLink() && readlinkSync(path) === target) return
  if (current && !current.isSymbolicLink()) throw new Error(`${path} exists and is not a link; move it away`)
  if (current) unlinkSync(path)
  symlinkSync(target, path)
}

function linkIntoWorkdir(links: Record<string, string>) {
  for (const [name, target] of Object.entries(links)) link(join(appData, name), target)
}

// A directory in the working directory with a link to each thing in `from` (a directory of the
// package), but for the names in `own`: those the caller makes. Links to what an update of the
// package no longer has are removed.
function mirrorIntoWorkdir(name: string, from: string, own: string[]) {
  const dir = join(appData, name)
  // Up to build-7 the whole of apps/ was one link.
  if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(dir)
  ensureDir(dir)
  const names = readdirSync(from).filter((entry) => !own.includes(entry))
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (!names.includes(entry) && lstatSync(path).isSymbolicLink()) unlinkSync(path)
  }
  for (const entry of names) link(join(dir, entry), join(from, entry))
}

let stopping = false
function stopChildren() {
  if (stopping) return
  stopping = true
  // New connections are refused from now on (not taken and then dropped): a front then finds,
  // or starts, the next engine.
  for (const server of signsOfLife) server.close()
  // postgres: SIGINT is a fast shutdown (rolls back open transactions, writes a checkpoint).
  // redis: SIGTERM saves and exits.
  for (const child of children) child.kill(child === children[0] ? 'SIGINT' : 'SIGTERM')
}

function stopOnSignals() {
  process.on('exit', stopChildren)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      stopChildren()
      setTimeout(() => process.exit(0), 2500).unref()
    })
  }
}

// Where the fronts find the engine: socket files in the data directory. A window opened as a new
// window gets a sandbox of its own on Dopame OS (its own temporary directory, network and process
// numbers) and with it a front of its own, but the data directory is the same directory on disk in
// all of them; a socket file there reaches across. So every window's front passes its connections
// to the one engine, wherever it was started, and no second engine opens the same database.
//   engine.sock         a sign of life of the engine (process numbers do not do: every sandbox
//                       counts from 1 again)
//   http.sock           Teable, passed on by the engine to PORT in its own network
//   front-<random>.sock a sign of life of each front whose window shows Teable
// (Elsewhere when the data directory's path is too long for a socket file's name.)
// And in the sandbox's own temporary directory:
//   engine-here.sock    the engine runs in this sandbox: its front is the one that hosts it
//   one-window          (a file) no second window could be opened: Teable shows in this window
const shared = Buffer.byteLength(join(appData, 'run', 'front-00000000.sock')) <= 100 ? join(appData, 'run') : sockets
const engineSocket = join(shared, 'engine.sock')
const httpSocket = join(shared, 'http.sock')
const frontSocket = join(shared, `front-${randomBytes(4).toString('hex')}.sock`)
const hereSocket = join(sockets, 'engine-here.sock')
const oneWindowFile = join(sockets, 'one-window')
const logFile = join(appData, 'teable.log')

/** Whether a process listens on the socket file. */
function answers(path: string) {
  return new Promise<boolean>((resolve) => {
    const socket = net.connect(path)
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    // Only "nobody there" means nobody: a connection that is cut (as these listeners do) still found one.
    socket.once('error', (error: NodeJS.ErrnoException) => resolve(error.code !== 'ENOENT' && error.code !== 'ECONNREFUSED'))
  })
}

// Kept here: Bun closes a server nothing refers to any more once the garbage collector finds it.
const signsOfLife: net.Server[] = []

const hangUp = (connection: net.Socket) => connection.on('error', () => {}).end()

/**
 * Passes a connection on, byte for byte, both ways. When the server side closes, the client side
 * is ended (after what is still on its way to it), not cut off.
 */
function relay(client: net.Socket, server: net.Socket) {
  client.on('error', () => server.destroy()).on('close', () => server.destroy())
  server.on('error', () => client.destroy()).on('close', () => client.end())
  client.pipe(server)
  server.pipe(client)
}

/** Passes a connection on to Teable. */
function toTeable(client: net.Socket) {
  relay(client, net.connect(port, '127.0.0.1'))
}

/** Whether Teable listens on PORT (in this process's network). */
function teableListens() {
  return new Promise<boolean>((resolve) => {
    const socket = net.connect(port, '127.0.0.1')
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}

/** Listens on the socket file; false when a live process does already. */
async function listenOn(path: string, replace = false, handle = hangUp) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (replace || (attempt > 0 && !(await answers(path)))) {
      try {
        unlinkSync(path)
      } catch {}
    }
    const server = net.createServer(handle)
    const listening = await new Promise<boolean>((resolve) => {
      server.once('error', () => resolve(false))
      server.listen(path, () => resolve(true))
    })
    if (listening) {
      signsOfLife.push(server)
      return true
    }
    if (await answers(path)) return false
  }
  return false
}

/** Teable, PostgreSQL and Redis. */
async function engine() {
  ensureDir(appData)
  ensureDir(sockets)
  ensureDir(shared)
  ensureLoader()
  if (process.env.TEABLE_ROLE === 'engine') {
    if (!(await listenOn(engineSocket))) {
      log('another engine runs: leaving')
      return
    }
    await listenOn(hereSocket, true)
    // The log is opened for appending by each front: started afresh when it has grown large.
    if (existsSync(logFile) && statSync(logFile).size > 20 * 1024 * 1024) truncateSync(logFile, 0)
  }
  stopOnSignals()
  await startPostgres()
  const redisSocket = await startRedis()
  await migrateDatabase()

  Object.assign(process.env, {
    NODE_ENV: 'production',
    PORT: String(port),
    SOCKET_PORT: String(port),
    PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN ?? 'http://acde.local',
    // Attachment links Teable hands out, and the base its own requests for them (imports) resolve
    // against: the window sends localhost:PORT to the backend, and Teable reaches itself there.
    STORAGE_PREFIX: `http://localhost:${port}`,
    // connection_limit: each of Teable's two Prisma clients would keep a pool of 2 × CPUs + 1
    // connections, each one a PostgreSQL process in the app's 1 GiB; 5 are plenty for one person.
    // Teable's DSN check wants a port; with host= a directory, PostgreSQL uses it only to name the
    // socket file (.s.PGSQL.5432), so this still never touches TCP.
    PRISMA_DATABASE_URL: `postgresql://${DB_USER}@localhost:5432/${DB}?host=${encodeURIComponent(sockets)}&schema=public&statement_cache_size=0&connection_limit=5`,
    BACKEND_CACHE_REDIS_URI: `redis://localhost:6379/0?path=${encodeURIComponent(redisSocket)}`,
    SECRET_KEY: secretKey(),
    // Relative on purpose: Teable joins it onto the working directory to find the front end's .env.
    NEXTJS_DIR: 'apps/nextjs-app',
    // next-i18next looks for its locales relative to the working directory, or here.
    I18N_LOCALES_PATH: join(teableRoot, 'packages/common-i18n/src/locales'),
    BACKEND_STORAGE_PROVIDER: 'local',
    BACKEND_STORAGE_LOCAL_PATH: join(appData, 'uploads'),
    API_DOC_DISENABLED: 'true',
    LOG_LEVEL: process.env.LOG_LEVEL ?? 'info',
  })
  // Teable resolves several paths against its working directory, as in its Docker image where that
  // is the install root: it reads static/, apps/nextjs-app/.env and dist/worker/ there and writes
  // .temporary/ there. The working directory is the (writable) data directory, and the read-only
  // parts are linked in from the package on every start, so an updated package is picked up.
  // node_modules too, as in the image: code loaded through these links has its path under the
  // working directory, and Bun resolves such a file's imports from there. Without a node_modules
  // above it Bun switches to auto-install and fetches what it cannot find (Next.js's optional
  // packages) from npm into ~/.bun, a tmpfs in Dopame's sandbox: 350 MB more memory, minutes of
  // downloads, and packages of other versions than the build's.
  linkIntoWorkdir({
    static: join(teableRoot, 'apps/nestjs-backend/static'),
    dist: join(teableRoot, 'apps/nestjs-backend/dist'),
    node_modules: join(teableRoot, 'node_modules'),
    // Teable looks for the data database's migrations in community/packages/db-data-prisma under
    // the working directory, and logs an error at every start when they are not there.
    community: teableRoot,
  })
  // apps/ the same, except for one directory that has to take writes: Next.js keeps the images it
  // has resized in apps/nextjs-app/.next/cache. Linked from the package that is read-only (EROFS),
  // which Next.js 16 does not catch: an unhandled rejection in the log for each image.
  mirrorIntoWorkdir('apps', join(teableRoot, 'apps'), ['nextjs-app'])
  mirrorIntoWorkdir('apps/nextjs-app', join(teableRoot, 'apps/nextjs-app'), ['.next'])
  mirrorIntoWorkdir('apps/nextjs-app/.next', join(teableRoot, 'apps/nextjs-app/.next'), ['cache'])
  ensureDir(join(appData, 'apps/nextjs-app/.next/cache'))
  process.chdir(appData)
  log(`starting Teable from ${teableRoot} on port ${port}`)
  await import(pathToFileURL(join(teableRoot, 'apps/nestjs-backend/dist/index.js')).href)

  if (process.env.TEABLE_ROLE === 'engine') {
    // Open to the fronts once Teable listens (it starts listening some seconds after the import).
    while (!(await teableListens())) await new Promise((resolve) => setTimeout(resolve, 250))
    await listenOn(httpSocket, true, toTeable)
    log('Teable is ready')
    // Stop (cleanly) once no window has shown Teable for 30 s: the last one was closed (the
    // window hosting the engine then closes too), or acdev dev or a test left the engine behind.
    let missed = 0
    setInterval(async () => {
      missed = (await fronts()) > 0 ? 0 : missed + 1
      if (missed < 3) return
      log('no front for 30 s: stopping')
      stopChildren()
      setTimeout(() => process.exit(0), 2500).unref()
    }, 10_000).unref()
  }
}

/** How many fronts with a Teable window run (the socket files of fronts that are gone are cleared away). */
async function fronts() {
  let found = 0
  for (const name of readdirSync(shared)) {
    if (!/^front-\w+\.sock$/.test(name)) continue
    if (await answers(join(shared, name))) found++
    else {
      try {
        unlinkSync(join(shared, name))
      } catch {}
    }
  }
  return found
}

/** Starts the engine unless it runs (or this front started it a moment ago). */
let spawnedAt = 0
let engineChild: ChildProcess | undefined
async function ensureEngine() {
  if (Date.now() - spawnedAt < 10_000 || (await answers(engineSocket))) return
  spawnedAt = Date.now()
  ensureDir(appData)
  // Its log is a file: the engine outlives the front, and with it the front's output.
  const out = openSync(logFile, 'a', 0o600)
  const libs = systemLibraries()
  const engineFile = libs && prismaEngine()
  // Memory is tight (the whole app has 1 GiB on Dopame OS, and ~/.bun is in memory there):
  // --smol has the garbage collector keep the heap smaller; --no-install keeps Bun from fetching
  // packages it cannot resolve into ~/.bun (Next.js's optional ones: 250 MB on a first start, which
  // got the app killed); Bun's cache of transpiled files (about 90 MB) goes to the data directory.
  const child = spawn(process.execPath, ['--smol', '--no-install', fileURLToPath(import.meta.url)], {
    detached: true,
    stdio: ['ignore', out, out],
    env: {
      ...process.env,
      TEABLE_ROLE: 'engine',
      BUN_RUNTIME_TRANSPILER_CACHE_PATH: ensureDir(join(appData, 'cache', 'bun')),
      // Measured on Dopame OS (the engine after a board was opened, 650 MB without these): the
      // garbage collector sized for 256 MB of memory, freed memory handed back at once, and two
      // threads instead of one per CPU for each of Teable's two Prisma engines: 620 MB.
      BUN_JSC_forceRAMSize: String(256 * 1024 * 1024),
      MIMALLOC_PURGE_DELAY: '0',
      TOKIO_WORKER_THREADS: '2',
      // No JIT: Teable's code runs in the interpreter. With the JIT the engine grew with use (eight
      // rounds of e2e/core-api.ts: 606 MB at the start, 767 MB after, still growing, machine code
      // and what the compilers keep; the garbage-collected heap stayed the same); without it 554 MB
      // and 584 MB. The rounds took as long either way (86 s and 84 s): the time goes to the
      // database, not to JavaScript.
      BUN_JSC_useJIT: 'false',
      ...(libs && {
        TEABLE_SYSTEM_LIBS: libs,
        LD_LIBRARY_PATH: [process.env.LD_LIBRARY_PATH, libs].filter(Boolean).join(':'),
        ...(engineFile && { PRISMA_QUERY_ENGINE_LIBRARY: engineFile }),
      }),
    },
    cwd: appData,
  })
  closeSync(out)
  engineChild = child
  child.on('exit', () => {
    if (engineChild === child) engineChild = undefined
  })
  child.unref()
  log(`engine started (pid ${child.pid}); its log: ${logFile}`)
}

const pageStyle = `
body{margin:0;height:100vh;display:grid;place-items:center;font:15px/1.6 system-ui,sans-serif;color:#1f1d26;background:#fff}
main{text-align:center;padding:24px}
.spinner{width:28px;height:28px;margin:0 auto 20px;border:3px solid #e4e2ec;border-top-color:#5b5770;border-radius:50%;animation:spin .9s linear infinite}
h1{margin:0 0 6px;font-size:17px;font-weight:600}p{margin:0;color:#6b6878;font-size:13px}
button{margin-top:18px;padding:7px 16px;font:inherit;font-size:13px;color:inherit;background:none;border:1px solid #c9c6d6;border-radius:8px}
@keyframes spin{to{transform:rotate(360deg)}}
@media (prefers-color-scheme:dark){body{color:#e8e6f0;background:#1f1d26}.spinner{border-color:#3a3746;border-top-color:#b9b5cc}p{color:#a29fb2}button{border-color:#4a4658}}`

function respond(socket: net.Socket, status: string, type: string, body: string, headers = '') {
  socket.end(
    `HTTP/1.1 ${status}\r\ncontent-type: ${type}; charset=utf-8\r\ncache-control: no-store\r\n${headers}` +
      `connection: close\r\ncontent-length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
  )
}

/** What the starting pages say about how long the start takes. */
function startingText(zh: boolean) {
  // The secret key is written once the database is set up.
  const firstStart = !existsSync(join(appData, 'secret-key'))
  return zh
    ? ['Teable 正在启动…', firstStart ? '第一次打开要初始化数据库，约 1 分钟。' : '约 10 秒。']
    : ['Starting Teable…', firstStart ? 'The first start sets up the database: about a minute.' : 'About 10 seconds.']
}

/** A page shown while the engine starts; it loads itself again until Teable answers. */
function startingPage(socket: net.Socket, request: string) {
  const zh = /^accept-language:\s*zh/im.test(request)
  const [title, detail] = startingText(zh)
  respond(socket, '503 Service Unavailable', 'text/html', `<!doctype html>
<html lang="${zh ? 'zh' : 'en'}"><head><meta charset="utf-8"><meta name="color-scheme" content="light dark">
<title>Teable</title>
<style>${pageStyle}</style></head>
<body><main><div class="spinner" role="progressbar"></div><h1>${title}</h1><p>${detail}</p></main>
<script>setTimeout(() => location.reload(), 3000)</script></body></html>`, 'retry-after: 3\r\n')
}

// The window that hosts the engine (see "Two windows, two sandboxes" at the top).
//
// Its page asks this front how things stand (GET /__teable_host/state) and, once Teable is ready,
// opens Teable in a new window and minimizes its own. After
// that it only waits: when the engine has stopped (no Teable window for 30 s) it closes its window,
// and with it the sandbox. Brought back by the person (it is in the dock) it minimizes itself
// again, after opening a Teable window when none is left (in the half minute before it closes). Where the page cannot open a second
// window (no acde:open: a browser; the call fails; no window's front shows up within 15 s: acdev
// dev, which runs one window per app) it says so (POST /__teable_host/one-window) and loads
// itself again: this front then passes page loads on to Teable like any other.
//
// An agent's call of one of the app's actions (acde.config.jsonc "actions") while Teable is not
// running makes the system start it and wait 10 s for a handler: less than Teable takes to start
// (12 to 20 s), so the pages' own handlers (images/acde.js) come too late and the call fails with
// no_handler. This window, the app's first, is there within a second or two: it takes the calls
// at once, answers them when Teable is ready, through the same code (images/acde.js, which it
// loads for the actions alone), and then opens the Teable window on what the calls made. With a
// Teable window there it gives the calls back (that window's page answers and shows the result);
// with none left, in the half minute before it closes, it takes them again.
const actionNames = [
  'list_tables', 'create_table', 'add_records', 'update_records', 'find_records', 'add_formula', 'link_tables',
  'add_rollup', 'import_csv', 'add_kanban', 'open_window', 'sign_up', 'sign_in',
]
const hostTitle = (zh: boolean) => (zh ? 'Teable 后台服务' : 'Teable background service')

function hostPage(socket: net.Socket, request: string) {
  const zh = /^accept-language:\s*zh/im.test(request)
  const [title, detail] = startingText(zh)
  const text = {
    title, detail,
    running: zh ? 'Teable 在后台运行' : 'Teable runs in the background',
    runningDetail: zh
      ? '这个窗口托管 Teable 的后台服务。关掉所有 Teable 窗口后约半分钟，它会自己退出。'
      : 'This window hosts Teable’s background service. It quits by itself about half a minute after the last Teable window is closed.',
    open: zh ? '打开 Teable 窗口' : 'Open a Teable window',
  }
  respond(socket, '200 OK', 'text/html', `<!doctype html>
<html lang="${zh ? 'zh' : 'en'}"><head><meta charset="utf-8"><meta name="color-scheme" content="light dark">
<title>${hostTitle(zh)}</title>
<style>${pageStyle}</style></head>
<body><main><div class="spinner" role="progressbar"></div><h1>${text.title}</h1><p>${text.detail}</p><button hidden>${text.open}</button></main>
<script type="module">
const text = ${JSON.stringify(text)}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const state = () => fetch('/__teable_host/state', { cache: 'no-store' }).then((r) => r.json())
const oneWindow = async () => {
  await fetch('/__teable_host/one-window', { method: 'POST' }).catch(() => {})
  location.reload()
  await new Promise(() => {})
}
let win, open
try {
  ;[{ window: win }, { open }] = await Promise.all([import('acde:window'), import('acde:open')])
} catch {
  await oneWindow()
}
// Agents' calls, taken before anything else: the system waits 10 s for these handlers.
const calls = []
const handled = []
let actions
try { ({ actions } = await import('acde:actions')) } catch {}
const takeCalls = () => {
  if (!actions || handled.length) return
  for (const name of ${JSON.stringify(actionNames)}) {
    try {
      handled.push(actions.handle(name, (args) => new Promise((resolve) => calls.push({ name, args, resolve, at: Date.now() }))))
    } catch {}
  }
}
const leaveCalls = () => { for (const off of handled.splice(0)) try { off() } catch {} }
takeCalls()
const failed = (message) => ({ error: { code: 'starting', message } })
// Answers the calls that wait, with the pages' own code; what they would show in a window is
// left for the Teable window opened next (as the open_window action does).
let answers
const answerCalls = async () => {
  if (!answers) {
    window.__teableHost = true
    await new Promise((resolve) => {
      const script = document.createElement('script')
      script.src = '/images/acde.js'
      script.onload = script.onerror = resolve
      document.head.append(script)
    })
    for (let i = 0; i < 100 && !window.__teableActions; i++) await sleep(50)
    answers = window.__teableActions
  }
  while (calls.length) {
    const call = calls.shift()
    call.resolve(answers
      ? await answers.answer(call.name, call.args).catch((error) => failed(String(error)))
      : failed('Teable has started, but its actions are not ready yet: try again in a few seconds.'))
  }
  const url = answers?.shows()
  if (url) try { localStorage.setItem('teable.acde.next-window', JSON.stringify({ url, at: Date.now() })) } catch {}
}
// A small window: it only says that Teable is starting, then that it runs in the background.
// (Asked for a few times: right after the load the window does not take a size yet.)
for (const delay of [0, 300, 1000]) setTimeout(() => { try { win.setBounds({ width: 440, height: 260 }) } catch {} }, delay)
let asked = 0      // when a Teable window was asked for
let shown = false  // a Teable window's front has been seen since
let windows = 0
// A file or a link Teable was started for (acde.config.jsonc "mimeTypes" and "schemes") comes to
// this window, the app's first: it is handed on to the Teable window, which acts on it
// (images/acde.js). One that comes later, while this window stays behind, gets a window too.
let pending = null
const openTeable = async (request = pending) => {
  pending = null
  asked = Date.now()
  shown = false
  try {
    await open('teable', request ?? null, { newWindow: true })
  } catch {
    await oneWindow()
  }
}
try {
  win.on('request', (request) => {
    if (asked) void openTeable(request)
    else pending = request
  })
} catch {}
// Out of sight: minimized (hide() leaves the window's outline on screen on acdes 0.2.1).
let tucked = false
const tuck = async () => {
  tucked = true
  try { await win.minimize() } catch { try { win.hide() } catch {} }
}
document.querySelector('button').onclick = () => openTeable()
// Brought back by the person (picked in the dock or the launcher: the system then shows this
// window): with no Teable window left they want Teable; otherwise there is nothing to see here.
win.on('activate', async () => {
  if (!tucked) return
  const now = await state().catch(() => null)
  if (now && now.windows > 0) void tuck()
  else if (Date.now() - asked > 3000) await openTeable()
})
for (;;) {
  const now = await state().catch(() => null)
  if (now) {
    windows = now.windows
    if (asked && !now.engine) {
      await win.close()
      break
    }
    if (now.ready && calls.length) {
      await answerCalls()
      // No Teable window to see the result in (all were closed): one is opened.
      if (asked && shown && windows === 0 && Date.now() - asked > 3000) await openTeable()
    }
    if (!asked && now.ready) await openTeable()
    // The calls go to a Teable window while there is one.
    if (shown) { if (windows > 0) leaveCalls(); else takeCalls() }
    if (asked && !shown && windows > 0) {
      shown = true
      leaveCalls()
      document.querySelector('.spinner').hidden = true
      document.querySelector('h1').textContent = text.running
      document.querySelector('p').textContent = text.runningDetail
      document.querySelector('button').hidden = false
      void tuck()
    }
    if (asked && !shown && Date.now() - asked > 15000) await oneWindow()
  }
  // A call cannot wait for ever (a first start sets up the database: up to a minute).
  while (calls.length && Date.now() - calls[0].at > 120000) {
    calls.shift().resolve(failed('Teable is still starting: open Teable, wait for its window, then try again.'))
  }
  await sleep(calls.length ? 300 : asked ? 2000 : 700)
}
</script></body></html>`)
}

/** Whether this front hosts the engine and shows the host page instead of Teable. */
let hosting = false

/** Whether the engine runs, or is starting, in this front's sandbox. */
async function engineIsHere() {
  for (;;) {
    if (await answers(hereSocket)) return true
    // An engine this front started a moment ago may not listen yet (or leaves: another one runs).
    if (!engineChild || Date.now() - spawnedAt > 5000) return false
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

/** Answers the host page's own requests; false for every other request. */
function hostRequest(client: net.Socket, request: string) {
  const [, method, path] = /^(\w+) (\S+)/.exec(request) ?? []
  if (path === '/__teable_host/state') {
    void Promise.all([answers(engineSocket), answers(httpSocket), fronts()]).then(([engineUp, ready, windows]) =>
      // engine: also while one this front started is still on its way up.
      respond(client, '200 OK', 'application/json', JSON.stringify({ engine: engineUp || !!engineChild, ready, windows })))
    return true
  }
  if (path === '/__teable_host/one-window' && method === 'POST') {
    log('no second window here: Teable shows in this one')
    writeFileSync(oneWindowFile, '')
    hosting = false
    void listenOn(frontSocket, true).then(() => respond(client, '200 OK', 'application/json', '{}'))
    return true
  }
  if (method === 'GET' && /^accept:[^\r\n]*text\/html/im.test(request)) {
    hostPage(client, request)
    return true
  }
  return false
}

/** Listens on PORT and passes each connection on to the engine, starting it when needed. */
async function front() {
  ensureDir(shared)
  ensureDir(sockets)
  await ensureEngine()
  hosting = process.env.TEABLE_WINDOWS !== 'one' && !existsSync(oneWindowFile) && (await engineIsHere())
  // Only a front whose window shows Teable counts as one for the engine (which stops without any).
  if (hosting) log('this window hosts the engine; Teable opens in a window of its own')
  else await listenOn(frontSocket, true)
  // With a file named debug-front in the data directory, each connection is logged.
  const debug = existsSync(join(appData, 'debug-front'))
  let connections = 0
  const server = net.createServer((client) => {
    const since = Date.now()
    const id = ++connections
    const trace = (what: string) => {
      if (!debug) return
      const line = Buffer.concat(early).toString('latin1').split('\r\n')[0]
      log(`#${id} ${Date.now() - since} ms ${what}: ${line}`)
    }
    client.on('close', () => trace('closed'))
    const early: Buffer[] = []
    const hold = (chunk: Buffer) => early.push(chunk)
    client.on('data', hold)
    client.on('error', () => client.destroy())
    const connect = () => {
      if (client.destroyed) return
      const upstream = net.connect(httpSocket)
      upstream.once('connect', () => {
        upstream.removeAllListeners('error')
        client.off('data', hold)
        trace('to the engine')
        for (const chunk of early) upstream.write(chunk)
        relay(client, upstream)
      })
      upstream.once('error', () => {
        upstream.destroy()
        if (client.destroyed) return
        void ensureEngine()
        // A page load (the window opening Teable) gets the "starting" page after a second, so
        // the window shows something; everything else waits for the engine.
        const request = Buffer.concat(early).toString('latin1')
        if (Date.now() - since > 1000 && /^GET /.test(request) && /^accept:[^\r\n]*text\/html/im.test(request)) {
          trace('starting page')
          startingPage(client, request)
        } else if (Date.now() - since > 300_000) {
          client.destroy()
        } else {
          setTimeout(connect, 250)
        }
      })
    }
    if (!hosting) return connect()
    // The host window's own requests are answered here, once their head is in; the rest goes on.
    const decide = () => {
      const request = Buffer.concat(early).toString('latin1')
      if (!request.includes('\r\n\r\n') && request.length < 65536) return void client.once('data', decide)
      if (hosting && hostRequest(client, request)) return trace('host')
      connect()
    }
    client.once('data', decide)
  })
  server.listen(port)
}

const role = !process.env.ACDE_APP_ID || process.env.TEABLE_ROLE === 'engine' ? engine : front
Promise.resolve()
  .then(role)
  .catch((error) => {
    console.error(`[teable-host] ${error instanceof Error ? error.stack : error}`)
    process.exitCode = 1
    stopChildren()
    setTimeout(() => process.exit(1), 2500).unref()
  })
