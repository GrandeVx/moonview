// Node host: native Dawn WebGPU (no browser), Skia canvas, ffmpeg.
import { create, globals } from 'webgpu'
import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import { readFileSync, existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import path from 'node:path'
import ffmpegPath from 'ffmpeg-static'
import { ROOT } from './root.ts'
import { sceneFile, soundFile } from './home.ts'
import { cache } from './cache.ts'
import { near, nodeMedia } from './media.ts'
import { MoonError } from '../core/index.ts'
import type { Host } from '../core/engine.ts'

Object.assign(globalThis, globals, { moonMedia: nodeMedia })
export { ROOT }
// npm can refuse to run the script that downloads ffmpeg: then the one of the system is used
export const FFMPEG = existsSync(ffmpegPath as unknown as string ?? '') ? (ffmpegPath as unknown as string) : 'ffmpeg'
export const NO_FFMPEG = `ffmpeg is missing: npm did not run the script that downloads it. Install it on the system (brew install ffmpeg), or repeat: npm install -g --allow-scripts=ffmpeg-static @grandevx/moonview`
const CORE = pathToFileURL(path.join(ROOT, 'src/core/index.ts')).href
// any scene file, anywhere on disk, can `import … from 'moonview'`
registerHooks({ resolve: (s, c, next) => (s === 'moonview' ? { url: CORE, shortCircuit: true } : next(s, c)) })

// Skia keeps a single weight per aliased family: each weight also gets a family of its own ("Moon Mono 300"), and 400 comes last to be the plain one
for (const w of [300, 500, 600, 400]) for (const name of [`Moon Mono ${w}`, 'Moon Mono']) GlobalFonts.registerFromPath(path.join(ROOT, `assets/fonts/inconsolata-latin-${w}-normal.woff2`), name)
for (const [f, n] of [['main', 'Main'], ['italic', 'Italic'], ['big', 'Big']]) GlobalFonts.registerFromPath(path.join(ROOT, `assets/fonts/math-${f}.woff2`), `Moon Math ${n}`)

let gpu: GPU, host: Host | null
/** macOS kills GPU work that hogs the machine. `lost` tells which devices died, so that renders can resume on a new one. */
export const lost = new WeakSet<GPUDevice>()
export async function nodeHost(): Promise<Host> {
  if (host && !lost.has(host.device)) return host
  gpu = create([])
  const ad = await gpu.requestAdapter({ powerPreference: 'high-performance' })
  if (!ad) throw new Error('No GPU adapter found')
  const l = ad.limits
  const device = await ad.requestDevice({ requiredFeatures: (['float32-filterable', 'float32-blendable', 'rg11b10ufloat-renderable'] as GPUFeatureName[]).filter(x => ad.features.has(x)), requiredLimits: { maxBufferSize: l.maxBufferSize, maxStorageBufferBindingSize: l.maxStorageBufferBindingSize, maxStorageBuffersPerShaderStage: l.maxStorageBuffersPerShaderStage } })
  device.addEventListener('uncapturederror', e => { if (lost.has(device)) return; console.error('GPU error:', (e as any).error.message); process.exitCode = 1 })
  device.lost.then(i => { if (i.reason !== 'destroyed') { lost.add(device); if (host?.device === device) host = null } })
  return (host = {
    device,
    createCanvas: (w, h) => createCanvas(w, h),
    uploadCanvas(canvas, tex) { device.queue.writeTexture({ texture: tex }, canvas.data(), { bytesPerRow: canvas.width * 4 }, [canvas.width, canvas.height]) },
    decodeAudio, cache,
  })
}

export async function decodeAudio(file: string) {
  if (!existsSync(file)) throw new MoonError(`audio file not found: ${file}`)
  const b = await run(FFMPEG, ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', '48000', '-'])
  const all = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~7))), n = all.length / 2
  const L = new Float32Array(n), R = new Float32Array(n)
  for (let i = 0; i < n; i++) { L[i] = all[i * 2]; R[i] = all[i * 2 + 1] }
  return { sr: 48000, L, R }
}
export function run(cmd: string, args: string[], input?: Uint8Array): Promise<Buffer> {
  return new Promise((ok, no) => {
    const p = spawn(cmd, args), out: Buffer[] = []; let err = ''
    p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => (err += d))
    p.on('error', (e: any) => no(e.code === 'ENOENT' && cmd === FFMPEG ? new MoonError(NO_FFMPEG) : e)); p.on('close', c => (c ? no(new Error(err.trim() || `${cmd} exited ${c}`)) : ok(Buffer.concat(out))))
    if (input) p.stdin.end(input)
  })
}

let bust = 0
/** import a scene module from disk; returns its default export and source */
export async function loadScene(file: string): Promise<{ def: any; source: string; file: string }> {
  const p = sceneFile(file); near.dir = path.dirname(p)
  const m = await import(pathToFileURL(p).href + (bust++ ? `?v=${bust}` : '')).catch(e => { const x = e.code === 'ERR_MODULE_NOT_FOUND' && e.message.match(/'([^']+)' imported from (.*)$/); throw x ? new MoonError(`${path.basename(x[2])} imports ${path.basename(x[1])}, which does not exist`) : e })
  let def = m.default
  if (typeof def === 'function') def = await def()
  if (!def?.duration) throw new MoonError(`${file}: default export must be a scene({...}) with a duration`)
  // audio files are relative to the scene, or live in sounds/
  const abs = (d: any) => (d?.audio?.file && !path.isAbsolute(d.audio.file) ? { ...d, audio: { ...d.audio, file: soundFile(d.audio.file, path.dirname(p)) } } : d)
  def = abs(def); if (def.isSequence) def = { ...def, shots: def.shots.map((x: any) => ({ ...x, scene: abs(x.scene) })) }
  return { def, source: readFileSync(p, 'utf8'), file: p }
}
