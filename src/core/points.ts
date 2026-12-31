// The light accumulator. Every sample of a form deposits a tiny amount of energy into a fixed-point HDR buffer
// (bilinear atomic splat). Motion blur, depth of field and soft edges are stochastic: each sample picks its own
// instant within the shutter and its own spot on the lens.
import type { Ctx } from './engine.ts'
import type { LayerBase, LayerDef, LayerRT, Frame, RGB } from './types.ts'
import type { BindSpec } from './gpu.ts'
import { type Form, Gen, FORM_WGSL } from './form.ts'
import { ev, type Sig } from './signal.ts'

export interface PointsOpts extends LayerBase {
  /** samples per frame at quality 1 (default 2e6, or the form's own) */ n?: number
  /** split samples in N continuous strands (trails, hair, filaments). `v` runs 0..1 along each */ strands?: number
  /** brightness: 1 = if light were spread evenly over a short-side square it would read 1.0 before exposure */ gain?: Sig
  color?: Sig<RGB>
  /** gaussian softness in design px (1080 short side) */ size?: Sig
  /** 0 = samples sit at regular steps along strands (dotted, wire look), 1 = random (continuous). Default 1 if strands, else 0 */ jitter?: number
  /** re-roll randoms every frame: boiling, film-like texture */ shimmer?: boolean
  /** per-sample colour via `col` */ rgb?: boolean
  /** opaque surface: nearest samples win, `col` is averaged. thickness in world units */ solid?: boolean | { thickness?: number; coverage?: number }
  /** hide behind solid layers drawn before this one */ occluded?: boolean
  /** exponential dimming with distance beyond the camera target */ fog?: Sig
  /** publish the on-screen bounding box as f.boxes[name] */ track?: boolean
  seed?: number
}

/** Turn a form into light. */
export function points(form: Form, o: PointsOpts = {}): LayerDef {
  return { kind: 'points', blend: o.solid ? 'over' : 'add', ...o, create: (ctx: Ctx) => createSplat(ctx, form, o) }
}

// small command buffers: macOS kills the device ("Impacting Interactivity") when one holds a shared GPU for too long
const CHUNK = 1_048_576
/** extra: bindings visible inside the form body (used by simulations) */
export async function createSplat(ctx: Ctx, form: Form, o: PointsOpts, extra: (BindSpec & { res: GPUBuffer | GPUTexture })[] = []): Promise<LayerRT> {
  const { gpu, W, H } = ctx, label = o.name ?? 'points'
  const g = new Gen(label, ctx.data, ctx.host)
  const fn = g.form(form)
  const strands = o.strands ?? form.strands ?? 1
  let n = Math.max(1, Math.round((o.n ?? form.n ?? 2e6) * ctx.quality))
  if (strands > 1) n = Math.max(2, Math.round(n / strands)) * strands
  const jitter = o.jitter ?? form.jitter ?? (strands > 1 ? 1 : 0)
  const solid = o.solid ? { thickness: 0.02, coverage: 1, ...(typeof o.solid === 'object' ? o.solid : {}) } : null
  const ch = solid ? 4 : o.rgb ? 3 : 1
  const units = solid ? 256 : Math.min(4096, 2 ** 31 / n)
  const acc = gpu.buffer(W * H * 4 * ch, undefined, `${label}.acc`)
  const hist = o.track ? gpu.buffer(128 * 4, undefined, `${label}.hist`) : null
  const useDepth = !!solid || !!o.occluded

  const binds: BindSpec[] = [{ name: 'L', as: 'uniform:LU' }, { name: 'K', as: 'uniform:vec4u' }, { name: 'acc', as: 'rw:array<atomic<u32>>' }]
  if (useDepth) binds.push({ name: 'dep', as: 'rw:array<atomic<u32>>' })
  if (hist) binds.push({ name: 'hist', as: 'rw:array<atomic<u32>>' })
  binds.push(...extra.map(({ name, as }) => ({ name, as })))

  const code = (depthPass: boolean) => /* wgsl */ `
struct LU { n:u32, strands:u32, units:f32, size:f32, jitter:f32, fog:f32, thick:f32, seed:u32 };
${FORM_WGSL}${g.code}
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) gid:vec3u,@builtin(num_workgroups) nw:vec3u){
  let i=K.x+gid.x+gid.y*nw.x*256u; if(i>=L.n){return;}
  let r=h4(i,L.seed^0xa511e9b3u); let r2=h4(i,L.seed^0x63d83595u);
  begin(r.x);
  let per=max(1u,L.n/L.strands);
  var I:In; I.i=i; I.n=L.n; I.f=(f32(i)+.5)/f32(L.n); I.id=i/per; I.strands=L.strands;
  I.v=(f32(i%per)+mix(.5,r.y,L.jitter))/f32(per);
  I.u=h4(i,L.seed); I.h=h4(I.id,L.seed^0x2545f491u);
  I.q=vec2f(f32(i*3242174889u),f32(i*2447445414u))*2.3283064365e-10;
  let o=${fn}(I);
  if(!(o.w>0.)){return;}
  var p=project(o.pos); if(!(p.z>.01)){return;}
  let sz=(o.size+L.size)*G.res.z*.5; if(sz>0.){ p=vec3f(p.xy+gauss2(r2.xy)*sz,p.z); }
  let coc=C.e.w*abs(p.z-C.d.w)/p.z*C.a.w*C.e.z; if(coc>.3){ p=vec3f(p.xy+inDisc(r2.zw)*coc,p.z); }
  let b=p.xy-.5;
  if(!(b.x>-1.&&b.y>-1.&&b.x<${W}.&&b.y<${H}.)){return;}
  let c=vec2i(floor(b)); let k=b-floor(b);
  let zq=u32(clamp(p.z*65536.,0.,4294967040.));
  ${depthPass ? `
  for(var j=0;j<4;j++){ let d=vec2i(j&1,j>>1); let s=c+d; if(any(s<vec2i(0))||s.x>=${W}||s.y>=${H}){continue;} atomicMin(&dep[s.y*${W}+s.x],zq); }` : `
  ${hist ? `if((i&7u)==0u&&p.x>=0.&&p.y>=0.&&p.x<${W}.&&p.y<${H}.){ atomicAdd(&hist[u32(p.x/${W}.*64.)],1u); atomicAdd(&hist[64u+u32(p.y/${H}.*64.)],1u); }` : ''}
  var e=min(o.w,64.)*L.units; if(L.fog>0.){ e*=exp(-L.fog*max(0.,p.z-C.c.w)); }
  let wt=vec4f((1.-k.x)*(1.-k.y),k.x*(1.-k.y),(1.-k.x)*k.y,k.x*k.y)*e;
  for(var j=0;j<4;j++){ let s=c+vec2i(j&1,j>>1); if(any(s<vec2i(0))||s.x>=${W}||s.y>=${H}){continue;}
    let px=u32(s.y*${W}+s.x);
    ${useDepth ? `if(zq>atomicLoad(&dep[px])+u32(L.thick*65536.)&&atomicLoad(&dep[px])!=0xffffffffu){continue;}` : ''}
    ${ch === 1 ? `let a=u32(wt[j]+r2.x); if(a>0u){atomicAdd(&acc[px],a);}`
    : `let a=vec3u(max(o.col,vec3f(0.))*wt[j]+vec3f(r2.x)); atomicAdd(&acc[px*${ch}u],a.x); atomicAdd(&acc[px*${ch}u+1u],a.y); atomicAdd(&acc[px*${ch}u+2u],a.z);${solid ? 'atomicAdd(&acc[px*4u+3u],u32(wt[j]+r2.x));' : ''}`}
  }`}
}`
  const main = await gpu.compute(label, binds, code(false))
  const dpass = solid ? await gpu.compute(`${label}.depth`, binds, code(true)) : null
  const resolve = await gpu.raster(`${label}.resolve`, [{ name: 'R', as: 'uniform:vec4f' }, { name: 'acc', as: 'read:array<u32>' }], /* wgsl */ `
fn fs(xy:vec2f,uv:vec2f)->vec4f{ let p=(u32(xy.y)*${W}u+u32(xy.x))*${ch}u;
  ${solid ? `let c=vec4f(f32(acc[p]),f32(acc[p+1u]),f32(acc[p+2u]),f32(acc[p+3u])); if(c.w<1.){return vec4f(0.);} let a=1.-exp(-c.w/${units}.*R.w); return vec4f(c.rgb/c.w*R.rgb*a,a);`
    : ch === 3 ? `return vec4f(min(vec3f(f32(acc[p]),f32(acc[p+1u]),f32(acc[p+2u]))*R.w*R.rgb,vec3f(6e4)),0.);`
      : `return vec4f(min(f32(acc[p])*R.w*R.rgb,vec3f(6e4)),0.);`} }`)

  const LU = gpu.uniform(32), R = gpu.uniform(16)
  const res = [acc, ...(useDepth ? [ctx.depth()] : []), ...(hist ? [hist] : []), ...extra.map(e => e.res)]
  const chunks: { bg: GPUBindGroup; K: GPUBuffer; count: number }[] = []
  for (let base = 0; base < n; base += CHUNK) {
    const K = gpu.uniform(16); gpu.write(K, new Uint32Array([base, 0, 0, 0]))
    chunks.push({ bg: main.bind(LU, K, ...res), K, count: Math.min(CHUNK, n - base) })
  }
  const rbg = resolve.bind(R, acc)
  const lu = new ArrayBuffer(32), lf = new Float32Array(lu), li = new Uint32Array(lu)
  const run = (p: typeof main) => { for (const c of chunks) { p.dispatch(ctx.enc, c.bg, Math.ceil(c.count / 256)); if (n > CHUNK / 2) ctx.flush() } }
  return {
    render(_enc, f: Frame, target) {
      li[0] = n; li[1] = strands; lf[2] = units; lf[3] = ev(o.size ?? 0, f); lf[4] = jitter; lf[5] = ev(o.fog ?? 0, f); lf[6] = solid?.thickness ?? 0.01
      li[7] = ((ctx.seed * 7919 + (o.seed ?? 0) * 104729 + (o.shimmer ? f.n * 15485863 : 0)) >>> 0)
      gpu.write(LU, lu)
      const area = (2 * f.cam.pxScale) ** 2, gain = ev(o.gain ?? 1, f), col = ev(o.color ?? [1, 1, 1], f)
      gpu.write(R, new Float32Array(solid ? [col[0] * gain, col[1] * gain, col[2] * gain, solid.coverage] : [...col, area / n / units * gain]))
      ctx.enc.clearBuffer(acc); if (hist) ctx.enc.clearBuffer(hist)
      if (dpass) run(dpass)
      run(main)
      resolve.draw(ctx.enc, rbg, target)
    },
    after: hist ? async f => {
      const h = new Uint32Array(await ctx.read(hist))
      const edge = (o: number, size: number): [number, number] => {
        let tot = 0; for (let i = 0; i < 64; i++) tot += h[o + i]
        if (!tot) return [0, 0]
        let a = 0, b = 63, s = 0
        for (; a < 63 && (s += h[o + a]) < tot * 0.01; a++);
        for (s = 0; b > 0 && (s += h[o + b]) < tot * 0.01; b--);
        return [a / 64 * size, (b + 1) / 64 * size]
      }
      const [x0, x1] = edge(0, W), [y0, y1] = edge(64, H)
      f.boxes[label] = [x0, y0, x1, y1]
    } : undefined,
    dispose() { for (const b of [acc, LU, R, hist, ...chunks.map(c => c.K)]) b?.destroy() },
  }
}
