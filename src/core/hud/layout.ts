import type { Frame } from '../types.ts'
export interface Rect { x: number; y: number; w: number; h: number }
/** where the panel goes relative to the picture. 'auto': right of it in landscape, below it otherwise */
export type SplitKind = 'auto' | 'below' | 'above' | 'right' | 'left'
export type Stage = [number, number, number, number]

const solve = (kind: SplitKind, landscape: boolean): Exclude<SplitKind, 'auto'> => (kind === 'auto' ? (landscape ? 'right' : 'below') : kind)
/** default share of the picture: a little less in square frames, where the panel would be too short */
export const auto = (aspect: number) => (aspect > 0.75 && aspect < 1.3 ? 0.54 : 0.6)
export const stageOf = (kind: SplitKind, k: number, landscape: boolean): Stage => ({ below: [0, 0, 1, k], above: [0, 1 - k, 1, k], right: [0, 0, k, 1], left: [1 - k, 0, k, 1] } as Record<string, Stage>)[solve(kind, landscape)]
/**
 * Reserve room for a panel: `scene({ stage: split(), hud: h => h.instrument() })`.
 * The camera centres on the remaining `fraction` of the frame; every `h.layout()` and preset reads it back, in any format.
 */
export const split = (kind: SplitKind = 'auto', fraction?: number) => (f: Frame): Stage => stageOf(kind, fraction ?? auto(f.W / f.H), f.W > f.H)
/** which split a stage came from, or null if the picture owns the whole frame */
export const kindOf = ([x, y, w, h]: Stage): Exclude<SplitKind, 'auto'> | null => (h < 0.98 && w > 0.98 ? (y < 0.01 ? 'below' : 'above') : w < 0.98 && h > 0.98 ? (x < 0.01 ? 'right' : 'left') : null)
export { solve }
