// Forms: a form is a function  sample → point.  Forms compose: morph, warp, repeat, union all return forms.
import { src } from './gpu.ts'

/** Collects WGSL and data while a tree of forms is being compiled. */
export class Gen {
  code = ''
  private k = 0
  private seen = new Map<any, string>()
  data: number[] | Float32Array = new Float32Array(0)
  label: string
  dataSink: DataSink
  /** gives forms a canvas to rasterise text and drawings (same object as ctx.host) */ host: any
  constructor(label: string, dataSink: DataSink, host?: any) { this.label = label; this.dataSink = dataSink; this.host = host }
  id(p = 'f') { return `${p}_${this.k++}` }
  /** add helper functions once */
  fns(code?: string, label = 'fns') { if (code && !this.seen.has(code)) { this.seen.set(code, ''); this.code += src(`${this.label}.${label}`, code) } }
  /** compile a form (memoised) → name of `fn name(I:In)->Pt` */
  form(f: Form): string {
    const hit = this.seen.get(f); if (hit) return hit
    const name = f.emit(this); this.seen.set(f, name); return name
  }
}
/** Scene-wide pool of vec4 data, bound as DATA. */
export class DataSink {
  chunks: Float32Array[] = []; size = 0
  private at = new Map<Float32Array, number>()
  /** returns offset in vec4 units */
  add(d: Float32Array) { const h = this.at.get(d); if (h !== undefined) return h; const o = this.size; this.chunks.push(d); this.size += Math.ceil(d.length / 4); this.at.set(d, o); return o }
  /** GPU programs run once, after upload, to fill reserved space (they compute into their own buffer, then copy into `data`) */
  fills: ((ctx: any, data: GPUBuffer) => Promise<void>)[] = []
  /** room for n vec4 computed on the GPU by `fill`; returns its offset */
  reserve(n: number, fill: (ctx: any, data: GPUBuffer, offset: number) => Promise<void>) { const o = this.size; this.size += n; this.fills.push((c, d) => fill(c, d, o)); return o }
  /** data that changes with time (videos): `update` returns what to write over a chunk, or null when it is still right */
  live: { offset: number; update(f: any): Promise<Float32Array | null> }[] = []
  merged() { let end = 4; for (const c of this.chunks) end = Math.max(end, (this.at.get(c)! + Math.ceil(c.length / 4)) * 4); const out = new Float32Array(end); for (const c of this.chunks) out.set(c, this.at.get(c)! * 4); return out }
}

export interface Form { isForm: true; /** default sample count */ n?: number; /** default strands */ strands?: number; /** default jitter */ jitter?: number; emit(g: Gen): string }

export const FORM_WGSL = /* wgsl */ `
struct In { i:u32, n:u32, id:u32, strands:u32, f:f32, v:f32, q:vec2f, u:vec4f, h:vec4f };
struct Pt { pos:vec3f, w:f32, col:vec3f, size:f32 };
`
const HEAD = 'let i=I.i; let n=I.n; let id=I.id; let strands=I.strands; let f=I.f; let v=I.v; let q=I.q; let u=I.u; let h=I.h;'

/**
 * A form from a WGSL body. In scope: i n (index,count) · f (i/n) · u (4 randoms) · q (2 quasi-randoms, evenly spread)
 * · id v h (strand index, position along strand 0..1, 4 per-strand randoms) · T (time) · P.* (params) · audio fns.
 * Write to: pos (vec3f) · w (light carried, default 1) · col (vec3f, with rgb/solid layers) · size (blur radius px).
 */
export function form(body: string, o: { fns?: string; n?: number; strands?: number; jitter?: number; data?: Float32Array; label?: string } = {}): Form {
  return { isForm: true, n: o.n, strands: o.strands, jitter: o.jitter, emit(g) {
    g.fns(o.fns)
    const name = g.id()
    const off = o.data ? g.dataSink.add(o.data) : 0
    g.code += `fn ${name}(I:In)->Pt{ ${HEAD} ${o.data ? `let D0=${off}u; let DN=${Math.ceil(o.data.length / 4)}u;` : ''} var pos=vec3f(0.); var w=1.; var col=vec3f(1.); var size=0.;${src(`${g.label}.${o.label ?? name}`, body)}return Pt(pos,w,col,size); }\n`
    return name
  } }
}
/** Modify another form: the body sees and rewrites pos, w, col, size of each point. */
export function warp(base: Form, body: string, o: { fns?: string } = {}): Form {
  return { isForm: true, n: base.n, strands: base.strands, jitter: base.jitter, emit(g) {
    const b = g.form(base); g.fns(o.fns); const name = g.id('warp')
    g.code += `fn ${name}(I:In)->Pt{ ${HEAD} let o=${b}(I); var pos=o.pos; var w=o.w; var col=o.col; var size=o.size;${src(`${g.label}.${name}`, body)}return Pt(pos,w,col,size); }\n`
    return name
  } }
}
