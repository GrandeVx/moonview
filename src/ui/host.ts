// The browser host: the same four things src/node/host.ts gives to the engine.
import type { Host } from '../core/engine.ts'
import type { MediaHost, MediaOpts, Pixels } from '../core/media.ts'
import { shrink } from '../core/media.ts'
import { api } from './api.ts'

export async function loadFonts() {
  const faces = [...[300, 400, 500, 600].map(w => new FontFace('Moon Mono', `url(/fonts/inconsolata-latin-${w}-normal.woff2)`, { weight: String(w) })), ...['Main', 'Italic', 'Big'].map(n => new FontFace(`Moon Math ${n}`, `url(/fonts/math-${n.toLowerCase()}.woff2)`))]
  await Promise.all(faces.map(async f => document.fonts.add(await f.load())))
}
// ---- pictures: a scene recompiles at every keystroke that matters, so files and decoded pictures are kept until they change ----
const got = new Map<string, Promise<ArrayBuffer>>(), seen = new WeakMap<ArrayBufferLike, Promise<Pixels>>(), small = new WeakMap<Pixels, Pixels[]>()
function part(file: string, what: 'bytes' | 'depth' | 'cut', v: number, o: MediaOpts) {
  const url = api.mediaPart(file, what, v, o), have = got.get(url); if (have) { got.delete(url); got.set(url, have); return have }
  const p = (async () => { const r = await fetch(url); if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `media not found: ${file}`); return r.arrayBuffer() })()
  got.set(url, p); p.catch(() => got.delete(url)); if (got.size > 60) got.delete(got.keys().next().value!); return p
}
async function pixels(bytes: Uint8Array): Promise<Pixels> {
  const b = await createImageBitmap(new Blob([bytes as any]), { premultiplyAlpha: 'none' }), g = new OffscreenCanvas(b.width, b.height).getContext('2d', { willReadFrequently: true })!
  g.drawImage(b, 0, 0); const { width, height } = b; b.close(); return { width, height, data: g.getImageData(0, 0, width, height).data }
}
export const browserMedia: MediaHost = {
  async read(file, o) {
    const i = await api.mediaInfo(file), side = (k: 'depth' | 'cut') => (i[k] ? part(file, k, i[k], {}) : undefined)
    const [bytes, depth, cut] = await Promise.all([part(file, 'bytes', i.v, i.pack ? o : {}), side('depth'), side('cut')]); return { ...i, bytes, depth, cut }
  },
  decode(bytes) {
    if (bytes.byteLength !== bytes.buffer.byteLength) return pixels(bytes) // a frame of a video
    let p = seen.get(bytes.buffer); if (!p) seen.set(bytes.buffer, (p = pixels(bytes))); return p
  },
  resize(p, w, h) { const l = small.get(p) ?? []; let r = l.find(x => x.width === w && x.height === h); if (!r) { l.push((r = shrink(p, w, h))); small.set(p, l) } return r },
}

const sounds = new Map<string, Promise<{ sr: number; L: Float32Array; R: Float32Array }>>()
export async function browserHost(onError: (m: string) => void, onLost: (m: string) => void): Promise<Host> {
  ;(globalThis as any).moonMedia = browserMedia
  const ad = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
  if (!ad) throw new Error('no adapter')
  const l = ad.limits
  const device = await ad.requestDevice({
    requiredFeatures: (['float32-filterable', 'float32-blendable', 'rg11b10ufloat-renderable'] as GPUFeatureName[]).filter(x => ad.features.has(x)),
    requiredLimits: { maxBufferSize: l.maxBufferSize, maxStorageBufferBindingSize: l.maxStorageBufferBindingSize, maxStorageBuffersPerShaderStage: l.maxStorageBuffersPerShaderStage },
  })
  device.addEventListener('uncapturederror', e => { e.preventDefault(); onError(e.error.message) })
  device.lost.then(i => { if (i.reason !== 'destroyed') onLost(i.message) })
  return {
    device,
    createCanvas: (w, h) => { const c = new OffscreenCanvas(w, h); c.getContext('2d', { willReadFrequently: false }); return c },
    uploadCanvas: (canvas, tex) => device.queue.copyExternalImageToTexture({ source: canvas }, { texture: tex, premultipliedAlpha: true }, [canvas.width, canvas.height]),
    decodeAudio(file) {
      let p = sounds.get(file)
      if (!p) {
        p = (async () => {
          const r = await fetch(api.audio(file)); if (!r.ok) throw new Error(`audio file not found: ${file}`)
          const b = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await r.arrayBuffer())
          return { sr: 48000, L: b.getChannelData(0), R: b.getChannelData(Math.min(1, b.numberOfChannels - 1)) }
        })()
        sounds.set(file, p); p.catch(() => sounds.delete(file))
      }
      return p
    },
    // the server keeps it, so what the terminal has solved opens at once here, and the other way round
    cache: {
      async get(key) { try { const r = await fetch(api.cache(key)); return r.status === 200 ? await r.arrayBuffer() : null } catch { return null } },
      put(key, data) { void fetch(api.cache(key), { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: data }).catch(() => {}) },
    },
  }
}

/** draws a texture on a canvas of any size, averaging the pixels it covers (thin lines survive downscaling) */
export class Screen {
  canvas: HTMLCanvasElement; private dev: GPUDevice; private ctx: GPUCanvasContext; private pipe: GPURenderPipeline; private smp: GPUSampler
  constructor(dev: GPUDevice, canvas: HTMLCanvasElement) {
    this.dev = dev; this.canvas = canvas; this.ctx = canvas.getContext('webgpu')!
    const format = navigator.gpu.getPreferredCanvasFormat(); this.ctx.configure({ device: dev, format, alphaMode: 'opaque' })
    const module = dev.createShaderModule({ label: 'screen', code: `
@group(0)@binding(0) var t:texture_2d<f32>; @group(0)@binding(1) var s:sampler;
struct V{@builtin(position) p:vec4f,@location(0) uv:vec2f};
@vertex fn vs(@builtin(vertex_index) i:u32)->V{ let q=vec2f(f32((i<<1u)&2u),f32(i&2u)); return V(vec4f(q*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),q); }
@fragment fn fs(v:V)->@location(0) vec4f{
  let d=vec2f(abs(dpdx(v.uv.x)),abs(dpdy(v.uv.y))); let r=d*vec2f(textureDimensions(t)); let n=clamp(vec2i(ceil(r-.05)),vec2i(1),vec2i(8)); var c=vec3f(0.);
  for(var y=0;y<n.y;y++){ for(var x=0;x<n.x;x++){ c+=textureSampleLevel(t,s,v.uv+d*((vec2f(f32(x),f32(y))+.5)/vec2f(n)-.5),0.).rgb; } }
  return vec4f(c/f32(n.x*n.y),1.); }` })
    this.pipe = dev.createRenderPipeline({ layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format }] } })
    this.smp = dev.createSampler({ magFilter: 'linear', minFilter: 'linear' })
  }
  draw(tex: GPUTexture) {
    const e = this.dev.createCommandEncoder(), p = e.beginRenderPass({ colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] })
    p.setPipeline(this.pipe); p.setBindGroup(0, this.dev.createBindGroup({ layout: this.pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: tex.createView() }, { binding: 1, resource: this.smp }] })); p.draw(3); p.end()
    this.dev.queue.submit([e.finish()])
  }
}
