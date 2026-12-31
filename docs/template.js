// one line that says what this is
import { scene, points, forms, morph, key, bloom } from 'moonview'

export default scene({
  duration: 8,
  format: '9:16',
  params: {
    k: key([1, 0], [3, 1, 'inOutCubic'], [5, 1], [7, 0, 'inOutCubic']),
  },
  camera: { yaw: f => f.t * 0.3, pitch: 0.25 },
  look: { grain: 0.15 },
  layers: [
    points(morph([forms.trefoil(), forms.sphere()], { k: 'P.k', mode: 'flow' }), { n: 3e6 }),
  ],
  post: [bloom()],
  hud: (h, f) => h.minimal({ title: 'knot -> sphere', sub: `k = ${f.P.k.toFixed(3)}` }),
})
