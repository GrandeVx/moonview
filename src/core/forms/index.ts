import * as geometry from './geometry.ts'
import * as nature from './nature.ts'
import * as dynamics from './dynamics.ts'
import * as data from './data.ts'
import { audio } from './sound.ts'
export * from './algebra.ts'
export { surface, curve, type X, type V3 } from './util.ts'
/** The library: `forms.trefoil()`, `forms.galaxy({arms:2})` … Every option takes a number or a WGSL expression ('P.k', 'sin(T)'); unit scale fits a radius of 1. */
export const forms = { ...geometry, ...nature, ...dynamics, ...data, audio }
