# audio
Sound as geometry: z = L + iR = Σ a·exp(±2πift). Synthesise a score, or analyse a file; both drive the picture.

Every voice: `at amp rev dly turn(°) pan as ev data`; sustained: `dur attack release`. amp/f accept `t=>value` or key().
**Tones** tone({f,s:+1|-1,phase,glide:Hz|[[t,Hz]],vib,detune,spin,harm}) chord({base,ratios,amps,signs,stagger,spin,drift}) drone pad sub(at,dur,amp,{f}) fm({f,ratio,index,bite}) pluck({f,decay,bright,angle})
**Strikes** kick(at,amp,{f0,f1,decay,sweep,punch}) hit(at,k,angle,{amp,decay,base}) click/tick(at,amp)
**Air** noise(at,dur,amp,{lo,hi,angle,env}) rumble riser({f0,f1,air}) whoosh({apex,hi,angle:[a,b]}) shimmer({density,f,ratios,grain}) rain({density,hiss,drops})
**Drawing** shape(fn|points|strokes,{f,spin,to,morph}) any closed curve becomes an oscillator · fn((t,T)=>[L,R],{at,dur})
**Time** root bpm beat(n) bar(n) every(period,from,to,(t,i)=>) euclid(hits,steps,rot) pattern('x..x',step,from,to,fn) note('A2') pick rand mark(name,t,data) on(name,fn)
**Bus** reverb({mix,decay,size}|false) delay({time,feedback,mix}) duck(.5) gain(sig) mute(at,dur) stop(at,dur) master({peak,drive,fade})
**Files** `audio:{file,gain,from,add:a=>a.on('kick',t=>…)}` → events onset kick hat beat. The file is looked up next to the scene, then in `sounds/`. `--audio track.mp3` tries another one without editing.
**Reading** JS: `f.feat('rms|low|mid|high|onset|centroid|width|pan|peak|flux|pitch|beat|phase|x0|x1|x2')`, `f.hit(event,decay)`. WGSL: `aRms/aLow/aMid/aHigh/aOnset(T) spec(x,T) wav(t) smp(i)`.
**Figures** counter-rotating p:q gives p+q lobes: 1:2 trefoil, 3:4 seven-point star, 5:6 eleven; 1:2:3:4:5:6 propeller. Loud subs and reverb blur the figure; `a.reverb(false)` = exact. `a.mute()` collapses it to a point: a dramatic device.
`moon listen <scene|file> -t 2` prints levels, tempo, events, ratios and the XY figure in braille.
JS spectrum: `f.spec(x, t?)`. Event labels on the HUD print `data.text` if given: `a.hit(t,3,90,{data:{text:'lock(12)'}})`. Short decays (kick .13, hit .07) keep phase figures legible. `morph` over `forms.audio`: avoid `stagger by:'f'` (strobes).
