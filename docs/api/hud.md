# hud
Instruments over the picture: live code panel, boxes, leaders, timeline, scopes, captions. Adapts to every format.

`stage: split()` (or `split('auto'|'below'|'above'|'right'|'left', fraction)`) reserves the panel; `hud: (h,f) => …` draws. Design px: short side 1080, `h.W × h.H`.
**Presets** `h.instrument({title,sub,box,label,conf,left,right,ribbon,gizmo,labels,markers,code,links,log,scopes,graphs,table,timeline,panel})` · `h.minimal({title,sub,typeFrom})` · `h.codeBelow({…})` with `split('auto',.7)`
**Code** `h.code(x?,y?,w?,h?,{scroll,speed,highlight,live,marks,typing,clip,loop,active,numbers,fade,whole,size,lead})` shows the scene's real source with live `P.x` values; `//@ 2.5` in the source scrolls there at 2.5 s. Returns `{rows,rect,at(line|text|regex)}`.
**Type** text lines chip num reveal type cursor equation(title,sub,x,y) font
**Picture** box(name|rect,{label,conf,corners,ticks}) (needs a `track:true` layer) marker(world|px,{kind,label}) net(points,{near,links,labels:'id'|'xy'|'both'|false,every,color}) tracking graph measure leader(from,to) fan(points,to) eventLabels({area,life,names}) at(world)
**Instruments** ruler ticks timeline wave scope spectrum bars graph(x,y,w,h,param|feature|fn) table matrix gizmo histogram log
**Primitives** hair frame rect poly dot fade(k,fn) withInk(fg,bg,fn) layout(). `TONE={hi:1,mid:.56,lo:.3}`. `h.c` is the raw Canvas2D context.
