/** starting points for `new scene`; small, complete, meant to be rewritten */
export const TEMPLATES: Record<string, { note: string; source: string }> = {
  points: { note: 'a form traced by light', source: `import { scene, form, points, key } from 'moonview'

const knot = form(\`
  let a = TAU*v*3.; let b = TAU*h.x; let r = .16*sqrt(h.y);
  let c = vec3f(sin(a)+2.*sin(2.*a), cos(a)-2.*cos(2.*a), -sin(3.*a))*.27;
  pos = c + r*vec3f(cos(b), sin(b), sin(b*2.));
  w = .3+.7*h.z;\`, { strands: 600 })

export default scene({
  title: 'untitled',
  duration: 8, fps: 30, format: '9:16',
  params: { open: key([0, 0], [4, 1, 'inOut'], [8, 0, 'inOut']) },
  camera: { yaw: f => f.t * .4, pitch: .3, dist: f => 4 - f.P.open * .6, aperture: .02 },
  layers: [
    points(knot, { n: 3e6, gain: .14, name: 'knot' }),
  ],
})
` },
  field: { note: 'a colour for every pixel', source: `import { scene, field, key } from 'moonview'

export default scene({
  title: 'untitled',
  duration: 8, fps: 30, format: '9:16',
  params: { rings: key([0, 6], [8, 14, 'smooth']) },
  layers: [
    field(\`
  let r = length(uv);
  let wave = cos(r*P.rings*TAU/2. - T*2. + 1.5*sin(atan2(uv.y, uv.x)*3. + T*.5));
  col = vec3f(pow(.5+.5*wave, 24.)*exp(-r*1.4));\`),
  ],
})
` },
  picture: { note: 'a photograph turns into light', source: `import { scene, media, picture, forms, points, warp, key } from 'moonview'

const photo = await media('PICTURE')

export default scene({
  title: 'untitled',
  duration: 8, fps: 30, format: '9:16',
  params: { loose: key([2, 0], [5, 1, 'inOut'], [7.5, 0, 'inOut']) },
  camera: { yaw: f => f.P.loose * .5 },
  layers: [
    picture(photo, { bw: 1, contrast: 1.2, when: [0, 2.2], fade: [0, .4] }),
    points(warp(forms.photo(photo, { bw: 1, relief: .6 }), \`pos += P.loose*.12*curl(pos*2.5 + T*.1);\`), { n: 4e6, gain: 1, when: [1.8, 8], fade: [.4, 0] }),
  ],
})
` },
  sound: { note: 'a score that moves the picture', source: `import { scene, form, points } from 'moonview'

const ring = form(\`
  let a = TAU*u.x; let s = wav(T - abs(u.x-.5)*.02);
  pos = vec3f(cos(a), sin(a), 0.)*(.7 + .16*s.x + .05*P.hit) + .008*vec3f(gauss2(u.yz), 0.);
  w = 1.;\`)

export default scene({
  title: 'untitled',
  duration: 8, fps: 30, format: '9:16',
  audio: a => {
    a.bpm = 90
    a.every(a.beat(1), 0, 7, t => a.kick({ at: t }))
    a.every(a.beat(1.5), 1, 7, (t, i) => a.pluck({ at: t, f: 220 * [1, 1.5, 2][i % 3] }))
    a.tone({ f: 110, at: 0, dur: 8, amp: .3 })
  },
  params: { hit: f => f.hit('kick'), low: f => f.feat('low') },
  camera: { pitch: f => .4 - f.P.low * .1, yaw: f => f.t * .1 },
  layers: [
    points(ring, { n: 2e6, gain: .06, name: 'ring' }),
  ],
})
` },
}
