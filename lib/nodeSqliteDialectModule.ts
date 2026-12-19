import { createRequire } from 'node:module'

// Load Node 22's built-in node:sqlite dynamically so TypeScript compiles cleanly under @types/node@22
const req = createRequire(__filename)
const { DatabaseSync } = req('node:sqlite') as {
  DatabaseSync: new (filename: string) => {
    exec: (sql: string) => void
    prepare: (sql: string) => {
      run: (...args: unknown[]) => { lastInsertRowid?: number | bigint, changes?: number | bigint }
      all: (...args: unknown[]) => Array<Record<string, unknown>>
      get: (...args: unknown[]) => Record<string, unknown> | undefined
    }
    close: () => void
  }
}

type Callback = (this: { lastID?: number, changes?: number }, err: Error | null, result?: unknown) => void

function normalizeValue (v: unknown): unknown {
  if (v === undefined || v === null) return null
  if (typeof v === 'boolean') return v ? 1 : 0
  if (v instanceof Date) return v.toISOString()
  if (Buffer.isBuffer(v)) return new Uint8Array(v)
  return v
}

function normalizeParams (params: unknown): unknown {
  if (Array.isArray(params)) {
    return params.map(normalizeValue)
  }
  if (params && typeof params === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(params as Record<string, unknown>)) {
      out[k] = normalizeValue(v)
    }
    return out
  }
  return []
}

function splitArgs (paramsOrCb?: unknown, maybeCb?: Callback): { params: unknown, cb?: Callback } {
  if (typeof paramsOrCb === 'function') {
    return { params: [], cb: paramsOrCb as Callback }
  }
  return { params: paramsOrCb ?? [], cb: maybeCb }
}

class NodeSqliteDatabase {
  private db!: InstanceType<typeof DatabaseSync>

  constructor (filename: string, modeOrCb?: number | Callback, maybeCb?: Callback) {
    const cb = typeof modeOrCb === 'function' ? modeOrCb : maybeCb
    try {
      this.db = new DatabaseSync(filename)
      this.db.exec('PRAGMA busy_timeout = 5000;')
      if (cb) queueMicrotask(() => cb.call({}, null))
    } catch (err) {
      if (cb) queueMicrotask(() => cb.call({}, err as Error))
      else throw err
    }
  }

  run (sql: string, paramsOrCb?: unknown, maybeCb?: Callback): this {
    const { params, cb } = splitArgs(paramsOrCb, maybeCb)
    try {
      const normalized = normalizeParams(params)
      const isEmptyArray = Array.isArray(normalized) && normalized.length === 0
      let lastID = 0
      let changes = 0

      if (isEmptyArray) {
        try {
          const stmt = this.db.prepare(sql)
          const res = stmt.run()
          lastID = Number(res.lastInsertRowid ?? 0)
          changes = Number(res.changes ?? 0)
        } catch {
          // Multi-statement or pragma/transaction statements that prepare() rejects
          this.db.exec(sql)
        }
      } else if (Array.isArray(normalized)) {
        const stmt = this.db.prepare(sql)
        const res = stmt.run(...normalized)
        lastID = Number(res.lastInsertRowid ?? 0)
        changes = Number(res.changes ?? 0)
      } else {
        const stmt = this.db.prepare(sql)
        const res = stmt.run(normalized)
        lastID = Number(res.lastInsertRowid ?? 0)
        changes = Number(res.changes ?? 0)
      }

      if (cb) queueMicrotask(() => cb.call({ lastID, changes }, null))
    } catch (err) {
      if (cb) queueMicrotask(() => cb.call({}, err as Error))
      else throw err
    }
    return this
  }

  all (sql: string, paramsOrCb?: unknown, maybeCb?: Callback): this {
    const { params, cb } = splitArgs(paramsOrCb, maybeCb)
    try {
      const normalized = normalizeParams(params)
      const stmt = this.db.prepare(sql)
      const rows = Array.isArray(normalized)
        ? stmt.all(...normalized)
        : stmt.all(normalized)
      const plainRows = rows.map((r) => Object.assign({}, r))
      if (cb) queueMicrotask(() => cb.call({}, null, plainRows))
    } catch (err) {
      if (cb) queueMicrotask(() => cb.call({}, err as Error))
      else throw err
    }
    return this
  }

  get (sql: string, paramsOrCb?: unknown, maybeCb?: Callback): this {
    const { params, cb } = splitArgs(paramsOrCb, maybeCb)
    try {
      const normalized = normalizeParams(params)
      const stmt = this.db.prepare(sql)
      const row = Array.isArray(normalized)
        ? stmt.get(...normalized)
        : stmt.get(normalized)
      const plainRow = row ? Object.assign({}, row) : undefined
      if (cb) queueMicrotask(() => cb.call({}, null, plainRow))
    } catch (err) {
      if (cb) queueMicrotask(() => cb.call({}, err as Error))
      else throw err
    }
    return this
  }

  exec (sql: string, cb?: Callback): this {
    try {
      this.db.exec(sql)
      if (cb) queueMicrotask(() => cb.call({}, null))
    } catch (err) {
      if (cb) queueMicrotask(() => cb.call({}, err as Error))
      else throw err
    }
    return this
  }

  serialize (fn?: () => void): this {
    if (fn) fn()
    return this
  }

  parallelize (fn?: () => void): this {
    if (fn) fn()
    return this
  }

  close (cb?: Callback): this {
    try {
      this.db.close()
      if (cb) queueMicrotask(() => cb.call({}, null))
    } catch (err) {
      if (cb) queueMicrotask(() => cb.call({}, err as Error))
      else throw err
    }
    return this
  }
}

const nodeSqliteDialectModule = {
  OPEN_READONLY: 1,
  OPEN_READWRITE: 2,
  OPEN_CREATE: 4,
  Database: NodeSqliteDatabase,
  verbose () {
    return nodeSqliteDialectModule
  }
}

export default nodeSqliteDialectModule
