// Cutting a film by editing its file: finds the shots of a `sequence([...])` in the source and rewrites only them.
// The file stays the only truth: the terminal (`moon cut`), the studio and a person with an editor all change the same text.
import { parseSync } from 'vite'
import { MoonError, TRANSITIONS } from '../core/index.ts'

/** as written in the file: a number or name is null when the source computes it */
export interface ShotText { /** scene file it comes from, when imported */ scene?: string; /** what the source calls it */ label: string; dur?: number | null; from?: number | null; trans?: { kind: string | null; dur: number | null } | null; /** its options can be rewritten */ editable: boolean; line: number }
export interface Montage { shots: ShotText[] }
export type Op =
  | { op: 'add'; scenes: string[]; at?: number; dur?: number; from?: number; trans?: TransText }
  | { op: 'set'; i: number; dur?: number | null; from?: number; trans?: TransText | null }
  | { op: 'move'; i: number; to: number } | { op: 'remove'; i: number }
  /** t: seconds inside the shot; now: how long it currently plays, and from where, if the file does not say */ | { op: 'split'; i: number; t: number; now: { dur: number; from: number } }
export interface TransText { kind?: string; dur?: number }

const n3 = (x: number) => String(+x.toFixed(3)), q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`
const RESERVED = new Set('break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static await sequence scene'.split(' '))
type Node = any
function walk(n: Node, f: (n: Node) => void) { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) return n.forEach(x => walk(x, f)); if (typeof n.type === 'string') f(n); for (const k in n) if (k !== 'type') walk(n[k], f) }
/** same length, comments blanked: positions stay valid */
const bare = (s: string) => s.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, c => c.replace(/[^\n]/g, ' '))

function find(src: string) {
  const { program, errors } = parseSync('film.js', src) as { program: Node; errors: { message: string }[] }
  if (errors.length) throw new MoonError(`the file does not parse: ${errors[0].message}`)
  const imports = program.body.filter((n: Node) => n.type === 'ImportDeclaration'), names = new Set<string>(), consts = new Map<string, Node>(); let own = ''
  for (const d of imports) for (const s of d.specifiers) { names.add(s.local.name); if (d.source.value === 'moonview' && s.imported?.name === 'sequence') own = s.local.name }
  walk(program, n => { if (n.type === 'Identifier') names.add(n.name); if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) consts.set(n.id.name, n.init) })
  let call: Node; const out = program.body.find((n: Node) => n.type === 'ExportDefaultDeclaration')
  for (const root of [out, program]) if (!call) walk(root, n => { if (!call && n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === own) call = n })
  if (!own || !call) throw new MoonError('this is not a film in shots: its file has no sequence([...])')
  let list = call.arguments[0]; if (list?.type === 'Identifier') list = consts.get(list.name)
  if (list?.type !== 'ArrayExpression' || list.elements.some((e: Node) => !e || e.type === 'SpreadElement')) throw new MoonError('the shots of this film are computed by its code: edit the file')
  return { imports, names, consts, list }
}
const prop = (o: Node, k: string) => o?.type === 'ObjectExpression' ? o.properties.find((p: Node) => p.type === 'Property' && !p.computed && (p.key.name ?? p.key.value) === k) : undefined
const number = (n: Node): number | null => (n?.type === 'Literal' && typeof n.value === 'number' ? n.value : null), text = (n: Node): string | null => (n?.type === 'Literal' && typeof n.value === 'string' ? n.value : null)
const fileOf = (d: Node) => (/^\.\/[^/]+\.js$/.test(d.source.value) ? d.source.value.slice(2, -3) : undefined)

export function read(src: string): Montage {
  const { imports, list } = find(src), from = new Map<string, string>()
  for (const d of imports) for (const s of d.specifiers) { const f = fileOf(d); if (f && (s.type === 'ImportDefaultSpecifier' || s.imported?.name === 'default')) from.set(s.local.name, f) }
  return { shots: list.elements.map((e: Node, i: number): ShotText => {
    const editable = e.type === 'ObjectExpression', v = prop(e, 'scene')?.value, tr = prop(e, 'trans')?.value, d = prop(e, 'dur'), f = prop(e, 'from'), scene = v?.type === 'Identifier' ? from.get(v.name) : undefined
    return { scene, label: scene ?? (v?.type === 'Identifier' ? v.name : e.type === 'Identifier' ? e.name : `shot ${i + 1}`), ...(d ? { dur: number(d.value) } : {}), ...(f ? { from: number(f.value) } : {}), ...(tr ? { trans: { kind: text(prop(tr, 'kind')?.value), dur: number(prop(tr, 'dur')?.value) } } : {}), editable, line: src.slice(0, e.start).split('\n').length }
  }) }
}

/** the array as movable pieces: each shot with the comments that belong to it */
function pieces(src: string, list: Node) {
  const el: Node[] = list.elements, lead: string[] = [], trail: string[] = []; let tail = ''
  const first = el.length ? src.slice(list.start + 1, el[0].start) : src.slice(list.start + 1, list.end - 1); if (el.length) lead[0] = first.trim(); else tail = first.trim()
  el.forEach((e, i) => {
    let gap = src.slice(e.end, i + 1 < el.length ? el[i + 1].start : list.end - 1); const c = bare(gap).indexOf(','); if (c >= 0) gap = gap.slice(0, c) + gap.slice(c + 1)
    const nl = gap.indexOf('\n'), a = nl < 0 ? gap : gap.slice(0, nl), b = nl < 0 ? '' : gap.slice(nl + 1); trail[i] = a.trim(); if (i + 1 < el.length) lead[i + 1] = b.trim(); else tail = b.trim()
  })
  return { items: el.map((e, i) => ({ text: src.slice(e.start, e.end), lead: lead[i], trail: trail[i] })), tail }
}
interface Piece { text: string; lead: string; trail: string }
function rebuild(src: string, list: Node, items: Piece[], tail: string) {
  const pad = src.slice(src.lastIndexOf('\n', list.start - 1) + 1).match(/^[ \t]*/)![0], ind = `${pad}  `, lines = (s: string) => s.split('\n').map(l => ind + l.trim())
  const out = items.flatMap(p => [...(p.lead ? lines(p.lead) : []), `${ind}${p.text},${p.trail ? ` ${p.trail}` : ''}`]); if (tail) out.push(...lines(tail))
  return `${src.slice(0, list.start)}[\n${out.join('\n')}\n${pad}]${src.slice(list.end)}`
}
const splice = (s: string, a: number, b: number, x: string) => s.slice(0, a) + x + s.slice(b)
/** write one option of an object literal; undefined removes it */
function put(src: string, o: Node, k: string, v: string | undefined): string {
  const p = prop(o, k); if (p) { if (v !== undefined) return splice(src, p.value.start, p.value.end, v)
    const i = o.properties.indexOf(p), next = o.properties[i + 1], prev = o.properties[i - 1]
    return next ? splice(src, p.start, next.start, '') : prev ? splice(src, prev.end, p.end, '') : splice(src, p.start, p.end, '') }
  if (v === undefined) return src
  const last = o.properties.at(-1); return last ? splice(src, last.end, last.end, `, ${k}: ${v}`) : splice(src, o.start, o.end, `{ ${k}: ${v} }`)
}
const transText = (t: TransText) => `{ kind: ${q(t.kind ?? 'fade')}, dur: ${n3(t.dur ?? 0.6)} }`, positive = (x: number | null | undefined, what: string, zero = false) => { if (x !== undefined && x !== null && !(Number.isFinite(x) && (zero ? x >= 0 : x > 0))) throw new MoonError(`${what}: ${x} is not a length in seconds`) }

/** 'light:.8' · 'iris' · 'cut' */
export function transition(s: string): TransText {
  const [kind, d] = s.split(':'), dur = d === undefined ? undefined : Number(d)
  if (!TRANSITIONS.includes(kind)) throw new MoonError(`no transition "${kind}" — ${TRANSITIONS.join(', ')}`)
  if (dur !== undefined && !(dur > 0)) throw new MoonError(`transition "${s}": write it as ${kind}:0.8`); return { kind, dur }
}

/** one edit of a film's source. `known` tells which scene files exist */
export function edit(src: string, op: Op, known?: (scene: string) => boolean): string {
  const at = (i: number) => { const n = find(src).list.elements.length; if (!Number.isInteger(i) || i < 0 || i >= n) throw new MoonError(`no shot ${i + 1}: the film has ${n}`); return i }
  /** shot i again, after the text moved */
  const shot = (i: number): Node => { const e = find(src).list.elements[at(i)]; if (e.type !== 'ObjectExpression') throw new MoonError(`shot ${i + 1} is written elsewhere in the file: edit it there`); return e }
  if (op.op === 'set') {
    positive(op.dur, 'dur'); positive(op.from, 'from', true); positive(op.trans?.dur, 'trans')
    if (op.dur !== undefined) src = put(src, shot(op.i), 'dur', op.dur === null ? undefined : n3(op.dur))
    if (op.from !== undefined) src = put(src, shot(op.i), 'from', op.from ? n3(op.from) : undefined)
    if (op.trans !== undefined) {
      const t = op.trans, had = prop(shot(op.i), 'trans')?.value
      if (!t || t.kind === 'cut') src = put(src, shot(op.i), 'trans', undefined)
      else if (had?.type !== 'ObjectExpression') src = put(src, shot(op.i), 'trans', transText(t))
      else { if (t.kind) src = put(src, had, 'kind', q(t.kind)); if (t.dur !== undefined) src = put(src, prop(shot(op.i), 'trans').value, 'dur', n3(t.dur)) }
    }
    return src
  }
  if (op.op === 'add') {
    positive(op.dur, 'dur'); positive(op.from, 'from', true); positive(op.trans?.dur, 'trans')
    const idents = op.scenes.map(name => {
      if (!/^[\w][\w-]*$/.test(name) || (known && !known(name))) throw new MoonError(`no scene "${name}"`)
      const { imports, names } = find(src), have = imports.find((d: Node) => fileOf(d) === name)?.specifiers.find((s: Node) => s.type === 'ImportDefaultSpecifier'); if (have) return have.local.name as string
      const base = name.replace(/[-_]+(\w)/g, (_, c) => c.toUpperCase()).replace(/^(\d)/, '_$1'); let id = base, k = 2; while (RESERVED.has(id) || names.has(id)) id = `${base}${k++}`
      const end = imports.at(-1).end; src = splice(src, end, end, `\nimport ${id} from './${name}.js'`); return id
    })
    const { list } = find(src), { items, tail } = pieces(src, list), i = Math.max(0, Math.min(items.length, op.at ?? items.length)), t = op.trans && op.trans.kind !== 'cut' ? `, trans: ${transText(op.trans)}` : ''
    items.splice(i, 0, ...idents.map(id => ({ text: `{ scene: ${id}${op.from ? `, from: ${n3(op.from)}` : ''}${op.dur ? `, dur: ${n3(op.dur)}` : ''}${t} }`, lead: '', trail: '' })))
    return rebuild(src, list, items, tail)
  }
  if (op.op === 'split') {
    const { t, now } = op; if (!(t > 0.02 && t < now.dur - 0.02)) throw new MoonError('the split must fall inside the shot')
    const second = edit(edit(src, { op: 'set', i: op.i, from: now.from + t, dur: now.dur - t, trans: null }), { op: 'set', i: op.i, dur: now.dur - t }), text = pieces(second, find(second).list).items[op.i].text
    src = edit(src, { op: 'set', i: op.i, dur: t }); const { list } = find(src), p = pieces(src, list); p.items.splice(op.i + 1, 0, { text, lead: '', trail: '' }); return rebuild(src, list, p.items, p.tail)
  }
  const i = at(op.i), { list } = find(src), { items, tail } = pieces(src, list)
  if (op.op === 'move') { const to = at(op.to); items.splice(to, 0, ...items.splice(i, 1)); return rebuild(src, list, items, tail) }
  if (items.length === 1) throw new MoonError('a film needs at least one shot')
  const id = prop(list.elements[i], 'scene')?.value?.name; items.splice(i, 1); src = rebuild(src, list, items, tail)
  const { imports } = find(src), d = imports.find((d: Node) => fileOf(d) && d.specifiers.length === 1 && d.specifiers[0].local.name === id) // an import nobody uses any more
  if (d) { let uses = 0; walk(parseSync('film.js', src).program, n => { if (n.type === 'Identifier' && n.name === id) uses++ }); if (uses <= 1) src = splice(src, d.start, src[d.end] === '\n' ? d.end + 1 : d.end, '') }
  return src
}

/** a new film from scenes */
export function film(scenes: string[], o: { dur?: number; from?: number; trans?: TransText } = {}, known?: (s: string) => boolean): string {
  if (!scenes.length) throw new MoonError('which scenes?')
  const src = edit(`// a film cut from other scenes: ${[...new Set(scenes)].join(', ')}\nimport { sequence } from 'moonview'\n\nexport default sequence([\n])\n`, { op: 'add', scenes, ...o }, known)
  return o.trans ? edit(src, { op: 'set', i: 0, trans: null }) : src // the first one opens the film
}
