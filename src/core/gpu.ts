// Thin layer over WebGPU: explicit bindings generated from a declarative list, readable errors.
import { PRELUDE } from './wgsl/prelude.ts'

export class MoonError extends Error {}

/** Shared by every shader. `begin(s)` loads time, params and camera at shutter fraction s. */
const COMMON = (paramStruct: string, paramLoad: string, extra: string) => /* wgsl */ `
struct Cam { a:vec4f, b:vec4f, c:vec4f, d:vec4f, e:vec4f }; // eye|focal, right|ortho, up|dist, fwd|focus, cx cy pxScale aperture
struct Globals { res:vec4f, time:vec4f, misc:vec4f, aud:vec4f, stage:vec4f, cam:array<Cam,2> };
@group(0)@binding(0) var<uniform> G:Globals;
@group(0)@binding(1) var<uniform> PP:array<vec4f,128>;
@group(0)@binding(2) var<storage,read> AU:array<vec2f>;
@group(0)@binding(3) var<storage,read> AF:array<f32>;
@group(0)@binding(4) var<storage,read> DATA:array<vec4f>;
@group(0)@binding(5) var LIN:sampler;
@group(0)@binding(6) var REP:sampler;
${paramStruct}
var<private> P:Params; var<private> T:f32; var<private> S:f32; var<private> C:Cam;
fn begin(s:f32){ S=s; T=mix(G.time.x,G.time.y,s);
${paramLoad}
  let c0=G.cam[0]; let c1=G.cam[1];
  C=Cam(mix(c0.a,c1.a,s),mix(c0.b,c1.b,s),mix(c0.c,c1.c,s),mix(c0.d,c1.d,s),mix(c0.e,c1.e,s)); }
/** world → (pixel x, pixel y, view depth) */
fn project(p:vec3f)->vec3f{ let d=p-C.a.xyz; let z=dot(d,C.d.xyz); let k=C.a.w*C.e.z/mix(max(z,1e-4),C.c.w,C.b.w); return vec3f(C.e.x+dot(d,C.b.xyz)*k, C.e.y-dot(d,C.c.xyz)*k, z); }
/** pixel → stage uv: short side is -1..1, y up */
fn stageUV(xy:vec2f)->vec2f{ return (xy-C.e.xy)/C.e.z*vec2f(1.,-1.); }
struct Ray { o:vec3f, d:vec3f };
fn camRay(xy:vec2f)->Ray{ let q=stageUV(xy)/C.a.w; let off=(C.b.xyz*q.x+C.c.xyz*q.y); let per=normalize(C.d.xyz+off); return Ray(C.a.xyz+off*C.c.w*C.b.w, normalize(mix(per,C.d.xyz,C.b.w))); }
// ---- audio: L is x, R is y ----------------------------------------------------------
fn smp(i:i32)->vec2f{ if(i<0||i>=i32(G.misc.w)){return vec2f(0.);} return AU[i]; }
/** interpolated stereo sample at t seconds */
fn wav(t:f32)->vec2f{ let x=t*G.aud.x; let i=floor(x); return mix(smp(i32(i)),smp(i32(i)+1),x-i); }
/** scalar feature k at time t (see docs: 0 rms 1 low 2 mid 3 high 4 onset 5 centroid ...) */
fn feat(k:i32,t:f32)->f32{ let n=i32(G.aud.y); let x=clamp(t*G.aud.z,0.,f32(n-1)); let i=i32(x); let st=i32(G.aud.w); return mix(AF[i*st+k],AF[min(i+1,n-1)*st+k],fract(x)); }
fn aRms(t:f32)->f32{return feat(0,t);} fn aLow(t:f32)->f32{return feat(1,t);} fn aMid(t:f32)->f32{return feat(2,t);} fn aHigh(t:f32)->f32{return feat(3,t);} fn aOnset(t:f32)->f32{return feat(4,t);}
/** spectrum magnitude, x 0..1 from 30 Hz to 16 kHz (log) */
fn spec(x:f32,t:f32)->f32{ if(t<0.){return 0.;} let nb=i32(G.aud.w)-16; let y=clamp(x,0.,1.)*f32(nb-1); let i=i32(y); return mix(feat(16+i,t),feat(16+min(i+1,nb-1),t),fract(y)); }
${extra}
`

export type BindSpec = { name: string; as: string }
// as: 'uniform:Type' | 'read:Type' | 'rw:Type' | 'tex' (texture_2d<f32>) | 'utex' (unfilterable) | 'store:format'

export interface Program { bind(...res: (GPUBuffer | GPUTexture | GPUTextureView)[]): GPUBindGroup }
export interface ComputeProgram extends Program { dispatch(enc: GPUCommandEncoder, bg: GPUBindGroup, x: number, y?: number, z?: number): void }
export interface RasterProgram extends Program { draw(enc: GPUCommandEncoder, bg: GPUBindGroup, target: GPUTexture | GPUTextureView, clear?: boolean): void }

const isTex = (x: any): x is GPUTexture => typeof x?.createView === 'function'

export class Gpu {
  dev: GPUDevice
  g0: GPUBindGroupLayout
  group0!: GPUBindGroup
  common = ''
  constructor(dev: GPUDevice) {
    this.dev = dev
    const v = GPUShaderStage.COMPUTE | GPUShaderStage.FRAGMENT
    this.g0 = dev.createBindGroupLayout({ label: 'globals', entries: [
      { binding: 0, visibility: v, buffer: { type: 'uniform' } }, { binding: 1, visibility: v, buffer: { type: 'uniform' } },
      ...[2, 3, 4].map(binding => ({ binding, visibility: v, buffer: { type: 'read-only-storage' as const } })),
      { binding: 5, visibility: v, sampler: { type: 'filtering' } }, { binding: 6, visibility: v, sampler: { type: 'filtering' } },
    ] })
  }
  setCommon(paramStruct: string, paramLoad: string, extra = '') { this.common = PRELUDE + COMMON(paramStruct, paramLoad, extra ? `//@src scene.wgsl\n${extra}\n//@end` : '') }
  buffer(size: number, usage = GPUBufferUsage.STORAGE, label = '') { return this.dev.createBuffer({ label, size: Math.max(16, Math.ceil(size / 4) * 4), usage: usage | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC }) }
  tex(w: number, h: number, format: GPUTextureFormat = 'rgba16float', label = '', mips = 1) {
    return this.dev.createTexture({ label, size: [Math.max(1, Math.round(w)), Math.max(1, Math.round(h))], format, mipLevelCount: mips, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST | (format === 'rgba16float' || format === 'rgba32float' || format === 'r32float' ? GPUTextureUsage.STORAGE_BINDING : 0) })
  }
  async module(label: string, code: string) {
    this.dev.pushErrorScope('validation')
    const m = this.dev.createShaderModule({ label, code })
    const info = await m.getCompilationInfo()
    const errs = info.messages.filter(x => x.type === 'error')
    await this.dev.popErrorScope()
    if (errs.length) throw new MoonError(formatErrors(label, code, errs))
    return m
  }
  private layout(binds: BindSpec[]) {
    const vis = GPUShaderStage.COMPUTE | GPUShaderStage.FRAGMENT
    const entries: GPUBindGroupLayoutEntry[] = []
    let decl = ''
    binds.forEach(({ name, as }, binding) => {
      const [k, ty] = as.split(/:(.*)/s)
      if (k === 'uniform') { entries.push({ binding, visibility: vis, buffer: { type: 'uniform' } }); decl += `@group(1)@binding(${binding}) var<uniform> ${name}:${ty};\n` }
      else if (k === 'read') { entries.push({ binding, visibility: vis, buffer: { type: 'read-only-storage' } }); decl += `@group(1)@binding(${binding}) var<storage,read> ${name}:${ty};\n` }
      else if (k === 'rw') { entries.push({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }); decl += `@group(1)@binding(${binding}) var<storage,read_write> ${name}:${ty};\n` }
      else if (k === 'tex' || k === 'utex') { entries.push({ binding, visibility: vis, texture: { sampleType: k === 'tex' ? 'float' : 'unfilterable-float' } }); decl += `@group(1)@binding(${binding}) var ${name}:texture_2d<f32>;\n` }
      else if (k === 'store') { entries.push({ binding, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only', format: ty as GPUTextureFormat } }); decl += `@group(1)@binding(${binding}) var ${name}:texture_storage_2d<${ty},write>;\n` }
      else throw new MoonError(`unknown bind kind ${as}`)
    })
    const g1 = this.dev.createBindGroupLayout({ entries })
    return { g1, decl, layout: this.dev.createPipelineLayout({ bindGroupLayouts: [this.g0, g1] }), bind: (...res: any[]) => this.dev.createBindGroup({ layout: g1, entries: res.map((r, binding) => ({ binding, resource: isTex(r) ? r.createView() : typeof r.mapAsync === 'function' ? { buffer: r } : r })) }) }
  }
  /** `code` must define the entry point `main` with @compute @workgroup_size */
  async compute(label: string, binds: BindSpec[], code: string, entry = 'main'): Promise<ComputeProgram> {
    const l = this.layout(binds)
    const module = await this.module(label, this.common + l.decl + code)
    const pipeline = await this.dev.createComputePipelineAsync({ label, layout: l.layout, compute: { module, entryPoint: entry } })
    return { bind: l.bind, dispatch: (enc, bg, x, y = 1, z = 1) => { const p = enc.beginComputePass(); p.setPipeline(pipeline); p.setBindGroup(0, this.group0); p.setBindGroup(1, bg); p.dispatchWorkgroups(x, y, z); p.end() } }
  }
  /** Fullscreen pass. `code` must define `fn fs(xy:vec2f, uv:vec2f)->vec4f` (xy pixel centre of the target, uv 0..1 y down) */
  async raster(label: string, binds: BindSpec[], code: string, format: GPUTextureFormat = 'rgba16float', blend?: GPUBlendState): Promise<RasterProgram> {
    const l = this.layout(binds)
    const module = await this.module(label, this.common + l.decl + code + `
struct _V{@builtin(position) p:vec4f,@location(0) uv:vec2f};
@vertex fn _vs(@builtin(vertex_index) i:u32)->_V{ let q=vec2f(f32((i<<1u)&2u),f32(i&2u)); return _V(vec4f(q*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),q); }
@fragment fn _fs(v:_V)->@location(0) vec4f{ return fs(v.p.xy,v.uv); }`)
    const pipeline = await this.dev.createRenderPipelineAsync({ label, layout: l.layout, vertex: { module, entryPoint: '_vs' }, fragment: { module, entryPoint: '_fs', targets: [{ format, blend }] } })
    return { bind: l.bind, draw: (enc, bg, target, clear = true) => { const p = enc.beginRenderPass({ colorAttachments: [{ view: isTex(target) ? target.createView() : target, loadOp: clear ? 'clear' : 'load', clearValue: [0, 0, 0, 0], storeOp: 'store' }] }); p.setPipeline(pipeline); p.setBindGroup(0, this.group0); p.setBindGroup(1, bg); p.draw(3); p.end() } }
  }
  uniform(size: number, label = '') { return this.dev.createBuffer({ label, size: Math.max(16, Math.ceil(size / 16) * 16), usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }) }
  write(b: GPUBuffer, data: ArrayBufferView | ArrayBuffer, at = 0) { this.dev.queue.writeBuffer(b, at, data as any) }
}

/** Wrap user WGSL so that errors point at the user's own lines. */
export const src = (label: string, body: string) => `\n//@src ${label}\n${body}\n//@end\n`

function formatErrors(label: string, code: string, errs: readonly GPUCompilationMessage[]) {
  const lines = code.split('\n')
  return errs.slice(0, 6).map(e => {
    let at = e.lineNum - 1, base = -1, where = label, depth = 0
    for (let i = at; i >= 0; i--) {
      if (lines[i].startsWith('//@end')) depth++
      const m = lines[i].match(/^\/\/@src (.*)/)
      if (m) { if (depth === 0) { base = i; where = m[1]; break } depth-- }
    }
    const rel = base >= 0 ? at - base : e.lineNum
    const ctx = [at - 1, at, at + 1].filter(i => i >= 0 && i < lines.length).map(i => `${i === at ? '>' : ' '} ${String(base >= 0 ? i - base : i + 1).padStart(4)} | ${lines[i]}`)
    ctx.splice(at > 0 ? 2 : 1, 0, `       | ${' '.repeat(Math.max(0, e.linePos - 1))}^`)
    return `WGSL ${where}:${rel}:${e.linePos} — ${e.message}\n${ctx.join('\n')}`
  }).join('\n\n')
}
