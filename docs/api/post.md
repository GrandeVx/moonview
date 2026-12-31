# post
Effects on light and image: bloom, streaks, rays, feedback, reflection, lensing, ascii, halftone, custom passes.

Use in scene `post:[…]` or per layer/group. All take `mix` and `space`. Sizes in design px (short side 1080). `center` = stage [x,y] or world [x,y,z].
**HDR** bloom({strength .5,radius 260,threshold 0,knee,color}) streak({strength .5,length 900,angle 0,threshold .8,falloff .45}) star({points 4,length 320,strength .6,angle,threshold 2}) rays({center,strength 1,length .9,decay .4,threshold}) zoomBlur({center,amount .15}) spinBlur({center,angle .15}) dirBlur({angle,length 80}) blur({radius 24})
feedback({decay .25 (half-life s),zoom 1,rotate,shift,center,warp:'vel = …',diffuse,mode:'max'|'add'|'over',trail,tint}) rates per second
reflect({y -.5,amount .5,blur .25,ripple .3,fade 1,stretch 1.2,keep 1}) lens({kind:'gravity'|'glass'|'fisheye',center,radius .35,strength 1,core .5,chroma}) warpImage('uv += …') kaleido({n 6,angle,turn,zoom,center}) mirror({axis,at}) displace({by:'layer',amount 60}) chroma({amount 6})
paint('col = …',{fns,inputs,memory}) — custom pass: `uv xy px img(xy) tx_<layer>(xy) T P`, with `memory` also `prev(xy)`.
**Display** ascii({cell 18,chars,region,contrast 1.4,gain 1.2,invert,color,tone,match:'shape'|'luma'}) halftone({cell 9,angle .4,kind:'dot'|'line'|'cross'}) dither({levels 2,kind:'bayer'|'blue',size 4}) palette({ramp:'blueprint'|'thermal'|'spectral'|'marble'|'silver'|'xray'|'sepia'|'gold'|'acid'|'blood'|[[place,[r,g,b]],…],shift,cycle,bands,keep}) mono({filter,contrast,tone}) insets([{from,to,size:[220,220],zoom 2,invert,fringe,on,line}]) magnified windows stretch({at,dir,length,wave}) pixels pulled out to the edge scanlines posterize edges({width,strength,keep,ink}) sharpen grade({contrast,lift,gamma,gain,saturation,tint}) duotone({dark,mid,light}) glitch({amount,rate,split,burst}) pixelate crt
On a layer or group, display effects see that layer as it will look on screen.
**Final** (after HUD) fade({in,out,color}) letterbox({ratio 2.39}) frameLine({inset,width,opacity,corners})

Recipes — beams: `rays({center,strength:1.2,length:.98,decay:.6})`. Lines/points: `bloom({strength:3}), streak(), star()`. Wet floor: `bloom({strength:.8,radius:400}), reflect({y:-.55,blur:.6,ripple:.8,amount:.7,fade:.8})`. Smoke: `feedback({decay:.7,mode:'add',diffuse:6,shift:[0,60],warp:'vel=.35*curl(vec3f(uv*2.,T*.3)).xy;'})` with low layer gain. Ink on paper: `look.invert:1` + `feedback({mode:'over'})`. Fast objects + feedback → `shutter:1`.
