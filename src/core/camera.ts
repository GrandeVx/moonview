import type { CameraDef, CamState, Frame, Vec3 } from './types.ts'
import { ev, wobble } from './signal.ts'

const sub = (a: number[], b: number[]): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: number[], b: number[]): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: number[]): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
export const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Right-handed, y up. yaw 0 looks from +z towards the origin, x to the right. */
export function evalCamera(c: CameraDef, f: Frame, stage: number[]): CamState {
  const target = (ev(c.target ?? [0, 0, 0], f)) as Vec3
  let yaw = ev(c.yaw ?? 0, f), pitch = ev(c.pitch ?? 0, f), roll = ev(c.roll ?? 0, f)
  const sh = ev(c.shake ?? 0, f)
  if (sh) { yaw += sh * wobble(f.t * 2.3, 1); pitch += sh * wobble(f.t * 2.7, 2); roll += sh * 0.6 * wobble(f.t * 1.9, 3) }
  let dist = ev(c.dist ?? 3, f), eye: Vec3, fwd: Vec3, right: Vec3
  if (c.eye) {
    eye = ev(c.eye, f); const d = sub(target, eye); dist = Math.hypot(...d) || 1e-3; fwd = norm(d)
    if (sh) fwd = norm([fwd[0] + sh * wobble(f.t * 2.3, 1), fwd[1] + sh * wobble(f.t * 2.7, 2), fwd[2]])
    right = Math.abs(fwd[1]) > 0.9999 ? [1, 0, 0] : norm(cross(fwd, [0, 1, 0]))
  } else {
    const back: Vec3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)]
    eye = [target[0] + back[0] * dist, target[1] + back[1] * dist, target[2] + back[2] * dist]
    fwd = [-back[0], -back[1], -back[2]]; right = [Math.cos(yaw), 0, -Math.sin(yaw)] // stable through the poles
  }
  let up = cross(right, fwd)
  if (roll) { const C = Math.cos(roll), S = Math.sin(roll); const r = right.map((x, i) => x * C + up[i] * S) as Vec3; up = up.map((x, i) => x * C - right[i] * S) as Vec3; right = r }
  const fov = ev(c.fov ?? 36.8699, f) * Math.PI / 180
  return { eye, right, up, fwd, focal: ev(c.zoom ?? 1, f) / Math.tan(fov / 2), dist, ortho: ev(c.ortho ?? 0, f), focus: ev(c.focus ?? dist, f), aperture: ev(c.aperture ?? 0, f), cx: stage[0] + stage[2] / 2, cy: stage[1] + stage[3] / 2, pxScale: Math.min(stage[2], stage[3]) / 2 }
}
export function projectJS(c: CamState, p: number[]): [number, number, number] {
  const d = sub(p, c.eye), z = dot(d, c.fwd), k = c.focal * c.pxScale / (Math.max(z, 1e-4) * (1 - c.ortho) + c.dist * c.ortho)
  return [c.cx + dot(d, c.right) * k, c.cy - dot(d, c.up) * k, z]
}
export const packCam = (c: CamState) => [...c.eye, c.focal, ...c.right, c.ortho, ...c.up, c.dist, ...c.fwd, c.focus, c.cx, c.cy, c.pxScale, c.aperture]

/** Sequence of camera setups with hard cuts: shots([0, camA], [2.5, camB]). Register the cut times via `cuts: cam.cuts`. */
export function shots(...list: [number, CameraDef][]): CameraDef & { cuts: number[] } {
  const at = (f: Frame) => { let k = 0; for (let i = 0; i < list.length; i++) if (f.t >= list[i][0] - 1e-6) k = i; return list[k][1] }
  const D: Record<string, any> = { yaw: 0, pitch: 0, roll: 0, dist: 3, target: [0, 0, 0], fov: 36.8699, zoom: 1, ortho: 0, aperture: 0, shake: 0 }
  const o: any = { cuts: list.slice(1).map(x => x[0]) }
  for (const k in D) o[k] = (f: Frame) => ev((at(f) as any)[k] ?? D[k], f)
  o.focus = (f: Frame) => ev((at(f) as any).focus ?? (at(f) as any).dist ?? 3, f)
  if (list.some(x => x[1].eye)) o.eye = (f: Frame) => {
    const c = at(f); if (c.eye) return ev(c.eye, f)
    const y = ev(c.yaw ?? 0, f), p = ev(c.pitch ?? 0, f), d = ev(c.dist ?? 3, f), g = ev(c.target ?? [0, 0, 0], f)
    return [g[0] + Math.sin(y) * Math.cos(p) * d, g[1] + Math.sin(p) * d, g[2] + Math.cos(y) * Math.cos(p) * d]
  }
  return o
}
