export * from './signal.ts'
export * from './types.ts'
export { shots } from './camera.ts'
export { form, warp, type Form } from './form.ts'
export { points, createSplat, type PointsOpts } from './points.ts'
export { field, type FieldOpts } from './field.ts'
export { Engine, Ctx, group, type Host, type Renderer, type EngineOpts } from './engine.ts'
export * from './hud.ts'
export { MoonError } from './gpu.ts'
import type { SceneDef } from './types.ts'
/** Declare a scene. `export default scene({ duration, layers, … })` */
export const scene = (def: SceneDef): SceneDef => def
export const FORMATS: Record<string, [number, number]> = { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080], '4:5': [1080, 1350], '21:9': [2520, 1080] }
export * from './forms/index.ts'
export * from './post/index.ts'
export * from './sim/index.ts'
export * from './sequence.ts'
export * from './audio/index.ts'
