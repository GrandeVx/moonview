import type { Sig } from './signal.ts'
import type { AudioTrack } from './audio/types.ts'
import type { AudioSpec } from './audio/index.ts'
import type { Hud } from './hud.ts'
import type { Blob, BlobsOpts } from './blobs.ts'

export type Vec3 = [number, number, number]
export type RGB = [number, number, number]

/** Everything known about "now". Passed to every signal and to the HUD. */
export interface Frame {
  /** seconds */ t: number
  /** frame index */ n: number
  /** seconds per frame */ dt: number
  /** scene duration, seconds */ dur: number
  /** 0..1 through the scene */ p: number
  fps: number
  W: number; H: number; aspect: number; portrait: boolean
  /** pixels per "design pixel" (1 at 1080 short side) — multiply HUD sizes by this */ px: number
  /** evaluated params */ P: Record<string, any>
  /** evaluated camera */ cam: CamState
  audio: AudioTrack
  /** decaying envelope since the last audio event with this name: 1 at the hit, → 0 */
  hit(name: string, decay?: number): number
  /** audio feature at current time: 'rms' | 'low' | 'mid' | 'high' | 'onset' | ... */
  feat(name: string, t?: number): number
  /** spectrum magnitude 0..1; x 0..1 = 30 Hz … 16 kHz (log) */
  spec(x: number, t?: number): number
  /** world → pixel, returns [x, y, depth]; depth<=0 means behind the camera */
  project(p: number[]): [number, number, number]
  /** screen bounding boxes of layers declared with `track: true`, in px: [x0,y0,x1,y1] */
  boxes: Record<string, [number, number, number, number]>
  /** what `blobs` of the scene follows in the picture of this frame, largest first */ blobs: Blob[]
  /** hard cuts of the scene, seconds */ cuts: number[]
  /** scene source text (for code panels) */ source: string
  /** region of the frame the camera is centred on (fractions x,y,w,h) */ stage: [number, number, number, number]
  /** the frame at any other instant, past or future (params, camera, audio; boxes are empty). Drives graphs and lanes */ at(t: number): Frame
}

export interface CamState { eye: Vec3; right: Vec3; up: Vec3; fwd: Vec3; focal: number; dist: number; ortho: number; focus: number; aperture: number; cx: number; cy: number; pxScale: number }

export interface CameraDef {
  /** orbit form (default): angles in radians around target */
  yaw?: Sig; pitch?: Sig; roll?: Sig; dist?: Sig; target?: Sig<number[]>
  /** or explicit eye position (overrides yaw/pitch/dist) */
  eye?: Sig<number[]>
  /** degrees across the short side. Default 36.87 → at dist 3 the short side spans exactly -1..1 */
  fov?: Sig
  zoom?: Sig
  /** 0 perspective … 1 orthographic */
  ortho?: Sig
  /** depth of field: aperture in world units (0 = off), focus = distance (default: dist) */
  aperture?: Sig; focus?: Sig
  /** handheld shake amplitude (radians) */
  shake?: Sig
}

export interface Look {
  /** scene-linear multiplier before the curve */ exposure?: Sig
  /** film: 1-exp(-x) · log: compresses huge density ranges · linear */ curve?: 'film' | 'log' | 'linear'
  gamma?: Sig
  /** paper: colour of zero light. ink: colour of full light. */ bg?: Sig<RGB>; fg?: Sig<RGB>
  /** 0 light-on-dark … 1 swaps bg/fg (ink on paper) */ invert?: Sig
  /** film grain 0..1 */ grain?: Sig
  vignette?: Sig
}

export interface LayerBase {
  name?: string
  opacity?: Sig
  /** computed but not shown: for others to read by `name` (`inputs`, `flashlight({ by, inside })`) */ hidden?: boolean
  /** visible only within [start, end] seconds, with soft edges of `fade` seconds */
  when?: [number, number]; fade?: number | [number, number]
  /** how it lands on layers below. Default 'add' for light, 'over' for solids/fields with alpha */
  blend?: 'add' | 'over' | 'screen' | 'mul' | 'max'
  /** effects applied to this layer only */
  post?: PostDef[]
}
export interface LayerDef extends LayerBase { kind: string; /** seconds of preroll its inner effects need, or how much at a given instant */ memory?: number | ((t: number) => number); create(ctx: any): Promise<LayerRT> }
export interface LayerRT {
  /** advance stateful simulation by one fixed step (globals already bound to that instant) */
  step?(enc: GPUCommandEncoder, f: Frame): void
  reset?(): void
  /** forget feedback effects only */ resetPost?(): void
  /** draw into `target` (rgba16float, already cleared to 0; premultiplied alpha) */
  render(enc: GPUCommandEncoder, f: Frame, target: GPUTexture, below: GPUTexture): void | Promise<void>
  /** called after submit, may read back */
  after?(f: Frame): Promise<void>
  dispose?(): void
}
/** space 'hdr': scene-linear light, before the look. 'display': 0..1 after the look, before HUD. 'final': after HUD. */
export interface PostDef { kind: string; space: 'hdr' | 'display' | 'final'; /** seconds of history it needs before a still, or how much at a given instant */ memory?: number | ((t: number) => number); create(ctx: any): Promise<PostRT> }
export interface PostRT {
  render(enc: GPUCommandEncoder, f: Frame, src: GPUTexture, dst: GPUTexture): void
  reset?(): void
  dispose?(): void
}

export interface SceneDef {
  title?: string
  duration: number
  fps?: number
  /** preferred output format, overridable from CLI/UI */
  format?: string
  seed?: number
  /** fraction of the frame the shutter stays open (0 = no motion blur, 0.5 = 180°) */
  shutter?: number
  /** named signals. Available as f.P.name in JS and P.name in every WGSL body */
  params?: Record<string, Sig<any>>
  audio?: AudioSpec
  camera?: CameraDef
  /** region of the frame (fractions x,y,w,h, y down) the camera is centred on. Default full frame */
  stage?: Sig<[number, number, number, number]>
  /** clip light to the stage */ clipStage?: boolean
  look?: Look
  layers: LayerDef[]
  post?: PostDef[]
  /** look at the finished picture and follow the spots in it: they arrive in `f.blobs`, `h.blobs()` draws them */ blobs?: BlobsOpts
  hud?: (h: Hud, f: Frame) => void
  /** hard cuts, seconds: motion blur never crosses them */
  cuts?: number[]
  /** simulation steps per second for stateful layers */
  simRate?: number
  /** extra WGSL functions visible to every shader of the scene */
  wgsl?: string
  /** seconds of preroll rendered before a still so feedback effects have history */
  memory?: number
}
export interface SequenceDef { title?: string; fps?: number; format?: string; shots: { scene: SceneDef; dur?: number; from?: number; trans?: { kind: string; dur: number; [k: string]: any } }[]; duration: number; isSequence: true; audio?: SceneDef['audio']; post?: PostDef[]; hud?: SceneDef['hud'] }
