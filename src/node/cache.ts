// What was long to compute once (solved diffusions), kept in .moon/cache under the hash of everything it depends on.
// Deleting any of it is always safe. The least recently used files go when the folder outgrows `moon config cache` (GB).
import fs from 'node:fs'
import path from 'node:path'
import { config, dirs } from './home.ts'

export const KEY = /^[0-9a-f]{64}$/
const dir = () => path.join(dirs().state, 'cache')
const limit = () => Number(config().cache ?? 2) * 1e9
const files = () => { try { return fs.readdirSync(dir()).flatMap(f => { try { const p = path.join(dir(), f), s = fs.statSync(p); return [{ p, f, size: s.size, used: s.mtimeMs }] } catch { return [] } }) } catch { return [] } }

/** the file of a key, marked as just used */
export function find(key: string): string | null { const p = path.join(dir(), key); try { const now = new Date(); fs.utimesSync(p, now, now); return p } catch { return null } }
/** where to write a key: call `keep` when the file is complete, `drop` if it never will be */
export function room(key: string) {
  fs.mkdirSync(dir(), { recursive: true }); const tmp = path.join(dir(), `${key}.${process.pid}.${Math.floor(performance.now() * 1000)}.part`)
  return { tmp, keep() { fs.renameSync(tmp, path.join(dir(), key)); prune() }, drop() { fs.rmSync(tmp, { force: true }) } }
}
function prune() {
  const max = limit(), now = Date.now(); let sum = 0
  for (const x of files().sort((a, b) => b.used - a.used)) { const part = !KEY.test(x.f); if (part ? now - x.used > 36e5 : (sum += x.size) > max) fs.rmSync(x.p, { force: true }) }
}
export const enabled = () => limit() > 0
export const usage = () => { const l = files(); return { files: l.length, bytes: l.reduce((a, x) => a + x.size, 0), limit: limit(), path: dir() } }
export const clear = () => { const u = usage(); fs.rmSync(dir(), { recursive: true, force: true }); return u }

/** a cache that fails is only a slower render */
export const cache = {
  async get(key: string) { try { const p = enabled() && find(key); if (!p) return null; const b = await fs.promises.readFile(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer } catch { return null } },
  async put(key: string, data: ArrayBuffer) { try { if (!enabled()) return; const r = room(key); try { await fs.promises.writeFile(r.tmp, new Uint8Array(data)); r.keep() } catch { r.drop() } } catch {} },
}
