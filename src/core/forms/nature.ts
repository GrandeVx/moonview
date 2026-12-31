// Living and physical things: flowers, trees, weather, skies, fields, bodies.
import type { Form } from '../form.ts'
import { lib, curve, x, v3, type X, type V3, type Base } from './util.ts'

const L = (o: Base, k: number) => `${x(o.lum ?? 1)}*${k}`

/**
 * Galaxy. `kind` 'rosette' (v14): stars on precessing ellipses r=p/(1+e·cos x), Δφ=2π(1+turn) per revolution — turn 3/8 closes after 8 and weaves swirling arcs.
 * 'arms': nested ellipses each turned a little further (`wind`), a density wave with two arms. Stars run along their orbits with T.
 */
export const galaxy = (o: Base & { kind?: 'rosette' | 'arms'; orbits?: number; e?: X; wind?: X; turn?: X; /** revolutions before a rosette closes */ laps?: number; r?: X; thick?: X; speed?: X; bulge?: X; dust?: X } = {}): Form => {
  const ros = (o.kind ?? 'rosette') === 'rosette', O = o.orbits ?? (ros ? 15 : 150)
  return lib(`
  let O=${O}u; let pr=max(1u,n/O); let oid=(i/pr)%O; let hh=h4(oid,17u); let kn=(f32(oid)+${ros ? '.5' : 'hh.x*.6'})/f32(O); let R=${x(o.r ?? 1.05)}; let p=R*(.05+${ros ? '.62' : '.95'}*pow(kn,1.25)); let ec=${x(o.e ?? (ros ? 0.44 : 0.62))}*ss(0.,.25,kn);
  let s=f32(i%pr)/f32(pr); let g=gauss3(u); ${ros ? `let LP=${o.laps ?? 8}.; let lap=fract(s+T*${x(o.speed ?? 0.02)}/pow(p+.2,1.5)/LP)*LP; let an=TAU*fract(lap); let rr=p*(1.-ec*ec)/(1.+ec*cos(an))*(1.+.006*g.y); let tw=TAU*lap*(1.+${x(o.turn ?? 0.375)})+${x(o.wind ?? 0.3)}*TAU*kn-T*.05;`
    : `let an=TAU*fract(s+T*${x(o.speed ?? 0.02)}/pow(p+.12,1.5)); let rr=p*sqrt(1.-ec*ec)/sqrt(1.-pow(ec*cos(an),2.)); let tw=an+${x(o.wind ?? 1.1)}*TAU*sqrt(kn)-T*.05;`}
  let tk=${x(o.thick ?? 0.012)}; let ds=${x(o.dust ?? (ros ? 0.12 : 0.3))}; let isD=step(1.-ds,h1(i+991u)); pos=vec3f(rr*cos(tw),0.,rr*sin(tw))+g*tk*(.05+isD*(1.4+3.*kn))+vec3f(0.,(hh.y-.5)*.05*kn,0.);
  w=(${ros ? '.6+.5*hh.z' : '.25+1.6*hh.z*hh.z'})*(.55+.45*kn)*exp(-pow(max(0.,kn-.75)*3.,2.))${ros ? '*(.45+.9*fract(s*LP*3.+hh.w))' : ''};
  let B=${x(o.bulge ?? (ros ? 0.04 : 0.1))}; if(h1(i+5551u)<B){ pos=onSphere(q)*vec3f(1.,.7,1.)*.22*R*pow(u.x,1.7)/(.25+u.x); w=.45; } w*=${L(o, 0.4)};`, { n: o.n ?? 3e6, label: 'galaxy' })
}
/** Dipole field lines r=L·sin²θ. `shells` × `meridians` lines; `wind` squeezes the day side (+x) and draws out a tail; `beads` lets pulses run along them. */
export const magnetosphere = (o: Base & { shells?: number; meridians?: number; r?: X; core?: X; wind?: X; beads?: X; speed?: X } = {}): Form => {
  const S = o.shells ?? 9, M = o.meridians ?? 26
  return lib(`let sh=f32(id%${S}u); let mr=f32(id/${S}u); let R=${x(o.r ?? 0.95)}*(.16+.84*pow((sh+1.)/${S}.,1.35)); let r0=${x(o.core ?? 0.06)}; let t0=asin(sqrt(min(1.,r0/R))); let th=mix(t0,PI-t0,v); let st=sin(th); let rr=R*st*st;
  let fi=TAU*(mr+.5*(sh%2.))/${M}.; pos=vec3f(rr*st*cos(fi),rr*cos(th),rr*st*sin(fi)); let wd=${x(o.wind ?? 0)}; if(wd>0.){ let xx=pos.x; pos.x=select(xx*(1.+wd*1.6*ss(0.,.7,-xx)*(1.+-xx)),xx/(1.+wd*xx*1.1),xx>0.); let tl=ss(.15,1.2,-pos.x); pos=vec3f(pos.x,pos.yz*(1.-.45*wd*tl)); }
  let bd=${x(o.beads ?? 0.55)}; w=${L(o, 0.36)}*(1.-bd+bd*2.2*pow(.5+.5*cos(TAU*(v*6.+h.x-T*${x(o.speed ?? 0.6)})),6.))*(.06+1.3*rr/R);`, { n: o.n ?? 1.6e6, strands: S * M, label: 'magnetosphere' })
}
/** Field lines of an oscillating dipole, (cos(r−t)/r + sin(r−t))·sin²θ = C — loops pinch off and fly away (v14). `sheets` planes around the axis, `levels` lines each. */
export const radiation = (o: Base & { levels?: number; sheets?: number; r?: X; k?: X; speed?: X } = {}): Form => {
  const lv = o.levels ?? 12, sh = o.sheets ?? 1
  return lib(`let tt=T*${x(o.speed ?? 2)}; let kr=${x(o.k ?? 11)}; let hh=h4(i,3u); let C=(f32(i%${lv}u)+.35)/${lv}.; let Cs=C*select(-1.,1.,(i/${lv}u)%2u==0u); let RR=kr*${x(o.r ?? 1)};
  var r=.02+RR*u.x; var st2=1.; if(u.w<.5){ st2=Cs/(cos(r-tt)/r+sin(r-tt)); } else { let s0=sin(PI*.5*u.y); st2=s0*s0; for(var j=0;j<7;j++){ let F=(cos(r-tt)/r+sin(r-tt))*st2-Cs; let dF=(-sin(r-tt)/r-cos(r-tt)/(r*r)+cos(r-tt))*st2; r=clamp(r-clamp(F/(dF+sign(dF)*1e-3),-.6,.6),.02,RR); } if(abs((cos(r-tt)/r+sin(r-tt))*st2-Cs)>.004){st2=2.;} }
  if(st2>0.&&st2<=1.){ let s0=sqrt(st2); let c0=sqrt(1.-st2)*select(-1.,1.,hh.x<.5); let az=PI*floor(hh.y*${sh}.)/${sh}.; let R=r/kr; pos=R*vec3f(s0*cos(az)*select(-1.,1.,hh.z<.5),c0,s0*sin(az)*select(-1.,1.,hh.z<.5)); w=${L(o, 0.5)}*(1.-ss(.6,1.,r/RR))*(.45+.75*C); } else { w=0.; }`, { n: o.n ?? 2.5e6, label: 'radiation' })
}
/** Collimated jet with a helical spine and shock knots, both ways (`both:false` = up only). `length`, opening `spread`, flow `speed`. */
export const jet = (o: Base & { length?: X; spread?: X; speed?: X; turns?: X; both?: boolean } = {}): Form => lib(`
  let sd=${o.both === false ? '1.' : 'select(-1.,1.,(id&1u)==0u)'}; let life=fract(v*.5+h.w-T*0.+T*${x(o.speed ?? 0.35)}*(.6+.8*h.z)); let s=mix(life,v,.0); let y=pow(life,1.15)*${x(o.length ?? 0.95)}; let wd=${x(o.spread ?? 0.26)}*(.06+pow(life,.75))*(1.-.35*pow(sin(life*PI*4.),2.));
  let an=TAU*(h.x+life*${x(o.turns ?? 1.6)}*(1.5-h.y)); let rr=wd*mix(sqrt(h.y),1.,.4); pos=vec3f(rr*cos(an),y,rr*sin(an))*vec3f(1.,sd,1.); pos+=noise3(pos*5.+vec3f(0.,-T*sd,h.z*2.))*.05*life; w=${L(o, 0.16)}*(1.-life)*(.3+life)*(1.+3.*pow(sin(life*PI*4.),8.))*ss(0.,.02,life)*sin(PI*v)*1.8;`, { n: o.n ?? 1.6e6, strands: 1400, label: 'jet' })
/** Fountain: ballistic arcs falling back, `height` peak, `radius` reach. Drops run along the arcs with T. */
export const fountain = (o: Base & { height?: X; radius?: X; speed?: X; base?: X; tiers?: number } = {}): Form => lib(`
  let tier=f32(id%${o.tiers ?? 3}u)/${o.tiers ?? 3}.; let tt=v; let H=${x(o.height ?? 1.45)}*(1.-.33*tier)*(.86+.14*h.y); let R=${x(o.radius ?? 0.62)}*(.35+.65*(1.-tier))*(.75+.5*h.z*h.z); let an=TAU*h.x; let y=4.*H*tt*(1.-tt); let rr=R*tt+.01;
  pos=vec3f(rr*cos(an),y+${x(o.base ?? -0.75)},rr*sin(an))+noise3(vec3f(h.x*40.,tt*3.-T*.8,h.y*9.))*.05*tt; let dr=fract(tt*(3.+3.*h.w)-T*${x(o.speed ?? 0.9)}+h.y); w=${L(o, 0.55)}*(.12+1.8*pow(dr,5.))*(.12+tt*1.1);`, { n: o.n ?? 1.8e6, strands: 2200, label: 'fountain' })
/** A bloom of veined petals in `layers` whorls. `open` 0 bud … 1 flat, `ruffle` edge frill, `curl` backward roll of the tips. */
export const flower = (o: Base & { petals?: number; layers?: number; open?: X; ruffle?: X; curl?: X; width?: X; r?: X; stamens?: X } = {}): Form => {
  const P = o.petals ?? 6, Y = o.layers ?? 4
  return lib(`let PN=${P * Y}u; let pr=max(1u,n/PN); let pk=(i/pr)%PN; let ly=f32(pk/${P}u); let ln=ly/${Math.max(1, Y - 1)}.; let ph=h4(pk,8u); let j=i%pr;
  let lines=46u; let pl=max(1u,pr/lines); var a=(f32((j/pl)%lines)+.5)/46.*2.-1.; var b=(f32(j%pl)+.5)/f32(pl); if(u.w<.4){ a=q.x*2.-1.; b=q.y; } else if(u.w<.52){ a=sign(a)*1.; }
  let op=${x(o.open ?? 0.72)}; let az=TAU*(f32(pk%${P}u)+.5*(ly%2.)+(ph.x-.5)*.25)/${P}.+ly*.3; let R=${x(o.r ?? 0.95)}*mix(1.,.42,ln)*(.92+.16*ph.y);
  let shape=pow(sin(PI*pow(b,.62)),.75); let hw=${x(o.width ?? 1.15)}*R*.42*shape; let el=mix(1.45,.12,op)+ln*.62*(1.3-op*.5); let bnd=el-${x(o.curl ?? 1)}*b*b*(.75-.3*ln)*op+(1.-b)*.5;
  let frill=${x(o.ruffle ?? 1)}*(sin(b*17.+a*5.+ph.z*9.)*.03+noise(vec3f(a*2.5,b*5.,ph.w*30.+T*.15))*.09)*a*a*b;
  let along2=vec2f(cos(bnd),sin(bnd))*R*b; let cup=(1.-a*a)*hw*-.38; var p0=vec3f(along2.x,along2.y+cup*.8+frill*2.*R,a*hw); p0.x+=frill*R;
  pos=vec3f(rot(p0.xz,az),p0.y).xzy-vec3f(0.,.18,0.); w=(.35+.9*b)*(1.+.8*a*a);
  if(h1(i+313u)<${x(o.stamens ?? 0.05)}){ let sk=h4(i%70u,77u); let e=sqrt(q.x); let sa=TAU*sk.x; let sp=.55*sk.y; let tip=ss(.93,1.,e); pos=vec3f(sin(sp*e)*cos(sa),cos(sp*e)*1.1,sin(sp*e)*sin(sa))*.36*e*${x(o.r ?? 0.95)}+tip*inBall(u.xyz)*.014-vec3f(0.,.16,0.); w=.6+tip*2.; } w*=${L(o, 0.3)};`, { n: o.n ?? 3e6, label: 'flower' })
}
/**
 * Bobbin lace (v12): sheets of crossing threads whose edge grows faster than their radius (hyperbolic frill), trimmed with scallops and picot loops.
 * `sheets` pleated discs gathered at one knot; `open` 0..1 blooms; `frill` ruffle depth; `scallops` loops around each edge.
 */
export const lace = (o: Base & { sheets?: number; open?: X; frill?: X; scallops?: number; r?: X; speed?: X; threads?: number } = {}): Form => {
  const S = o.sheets ?? 7, TH = o.threads ?? 288, SC = o.scallops ?? 72
  return lib(`let SN=${S}u; let pr=max(1u,n/SN); let sk=(i/pr)%SN; let j=i%pr; let hh=h4(sk,51u); let kn=(f32(sk)+.5)/${S}.; let kind=h1(i^0x3c6ef372u); let op=${x(o.open ?? 1)};
  let TN=${TH}u; let pt=max(1u,pr/TN); let th=(j/pt)%TN; let s=(f32(j%pt)+.5)/f32(pt); let dirn=select(-1.,1.,(th&1u)==0u); let t0=f32(th/2u)*2./${TH}.; var r=s; var an=t0+dirn*(.5/${SC}.+.05*s*s*s); w=.3+.7*s;
  if(kind<.42){ let row=floor(u.x*8.); let t=u.y; let N1=${SC}.; an=t; w=1.;
    if(row<3.){ let rb=array<f32,3>(.62,.8,1.)[u32(row)]; r=rb+.045*rb*abs(sin(PI*t*N1)); }
    else if(row<5.){ let rb=select(.8,1.,row>3.5); r=rb+.045*rb*abs(cos(PI*t*N1)); }
    else if(row<7.){ let c=(floor(t*N1*3.)+.5)/(N1*3.); let lp=TAU*u.z; let rc=1.+.045*abs(sin(PI*c*N1))+.014; an=c+.0022*cos(lp); r=rc+.014*sin(lp); w=.8; }
    else { let c=floor(t*N1)/N1; let lp=TAU*u.z; let k3=.5+.5*floor(u.w*3.)/3.; an=c+.5/N1+.0042*k3*cos(lp); r=.9+.032*k3*sin(lp); w=1.; } }
  let A=TAU*an; let tm=T*${x(o.speed ?? 0.12)}; let F=${x(o.frill ?? 1)}; let c3=vec3f(cs(A)*.8,hh.x*40.+tm); let r2=r*r; let ruf=F*(noise(c3)*.8*r2+sin(A*5.+hh.y*TAU+tm+1.5*noise(c3*1.7))*.16*r2*r+sin(A*13.+hh.z*TAU+3.*noise(c3+3.))*.05*r2*r2);
  let el=mix(1.42,-.5,kn)+ruf*1.25; let RR=${x(o.r ?? 0.88)}*(.72+.34*hh.w)*op; let fold=mix(1.5,el,op); pos=vec3f(cos(fold)*cos(A),sin(fold),cos(fold)*sin(A))*r*RR; let sw=F*.09*r2*cos(A*13.+hh.z*TAU); pos=vec3f(rot(pos.xz,sw),pos.y); w*=${L(o, 0.5)};`, { n: o.n ?? 5e6, label: 'lace' })
}
/** Jellyfish: pulsing bell, ribbed skin, frilled arms and long tentacles, swimming with T. */
export const jellyfish = (o: Base & { r?: X; pulse?: X; tentacles?: number; length?: X; y?: X } = {}): Form => lib(`
  let ps=sin(T*${x(o.pulse ?? 2)}); let R=${x(o.r ?? 0.5)}; let kd=h1(i^0x9e3779b9u); let rim=R*(1.+.13*ps); let yr=-.14*ps*R;
  if(kd<.5){ var a=q.x; let b=q.y; if(u.w<.5){ a=floor(a*48.)/48.; } else if(u.w<.6){ a=q.x; } var bb=b; if(u.w>.9){ bb=floor(b*14.)/14.; } let th=bb*1.75; let sc=.05*bb*bb*sin(a*TAU*16.); let rr=rim*sin(th)*(1.+sc*.6)*mix(1.,1.-.1*ps,ss(1.2,1.75,th)); pos=vec3f(rr*cos(TAU*a),R*.92*cos(th)+yr*bb+sc*.2,rr*sin(TAU*a)); if(u.z<.25){ pos=pos*vec3f(.72,.7,.72)+vec3f(0.,.03,0.); } w=.62; }
  else if(kd<.8){ let N=${o.tentacles ?? 64}u; let k=i%N; let hh=h4(k,12u); let s=q.x; let Ln=${x(o.length ?? 1.35)}*(.45+.75*hh.x); let an=TAU*(f32(k)+.4*hh.y)/f32(N); let sw=s*s; let ph=s*5.-T*1.6+hh.z*2.; let rr=rim*(.97-.35*s+.12*sin(ph)*s); pos=vec3f(rr*cos(an),yr-R*.16-s*Ln,rr*sin(an))+vec3f(sin(ph+hh.w*3.),0.,cos(ph*.8+hh.y*5.))*.13*sw; pos+=curl(vec3f(pos.xz*1.2,s*1.5-T*.25).xzy)*.05*sw; w=(1.-s)*(1.-s*.4)*1.05; }
  else { let k=f32(i%5u); let s=q.y; let a=(q.x-.5); let an=TAU*k/5.+s*1.3+.3*sin(T*.5+k); let fr=sin(s*34.+k*2.+T*1.2)*.05*(.3+abs(a)*3.); let wd=.24*(1.-s)*(.4+.6*sin(s*9.+k)*sin(s*9.+k))+.03; let c=vec3f(cos(an),0.,sin(an))*R*(.2+.16*s); pos=c+vec3f(cos(an+1.57)*a*wd+fr*cos(an),R*.2-s*${x(o.length ?? 1.35)}*.68,sin(an+1.57)*a*wd+fr*sin(an)); pos.x+=.07*sin(s*4.-T*1.3)*s; w=.55*(1.-s*.75); }
  pos.y+=${x(o.y ?? 0.35)}; w*=${L(o, 0.42)};`, { n: o.n ?? 2.5e6, label: 'jellyfish' })
/** Tree: every strand walks from the root to a different twig, choosing its branches by hash digits. `levels`, `angle` spread, `shrink` per level, `sway`, `grow` 0..1, `leaves` share of light at the tips. */
export const tree = (o: Base & { levels?: number; branches?: number; angle?: X; shrink?: X; trunk?: X; sway?: X; grow?: X; leaves?: X; base?: X } = {}): Form => {
  const Lv = o.levels ?? 9, B = o.branches ?? 2
  return lib(`let g0=${x(o.grow ?? 1)}; let tt=v*f32(${Lv})*g0; var p=vec3f(0.); var d=vec3f(0.,1.,0.); var Ln=${x(o.trunk ?? 0.44)}; var key=id*2654435761u; var node=1u; let sr=vec3f(h.xyz-.5)*2.; var rad=.085;
  for(var lv=0;lv<${Lv};lv++){ let t1=sat(tt-f32(lv)); if(t1<=0.){break;} let dg=(pcg(key+u32(lv)*7919u))%${B}u; let hh=h4(node*31u+u32(lv),5u); node=node*${B}u+dg+1u;
    var nd=d; if(lv>0){ let B0=basis(d); let az=TAU*(f32(dg)/${B}.+hh.x*.6)+f32(lv)*2.4; let an=${x(o.angle ?? 0.5)}*(.55+.8*h4(node,6u).y); nd=normalize(B0*vec3f(sin(an)*cs(az),cos(an))+vec3f(0.,.06,0.)); }
    nd=normalize(nd+${x(o.sway ?? 0.06)}*vec3f(sin(T*.9+p.y*2.+f32(lv)*.4),0.,cos(T*.7+p.x*2.))*(.2+.1*f32(lv))); let l1=Ln*(.8+.4*hh.z); let k=t1; let m=normalize(mix(d,nd,ss(0.,.6,k*.6+.1))+1e-5); p+=mix(m,nd,k)*l1*k; d=nd; Ln*=${x(o.shrink ?? 0.77)}; rad*=.66; }
  pos=p+sr*rad*.55+vec3f(0.,${x(o.base ?? -0.92)},0.); w=.16+.84*ss(.5,7.,tt); if(tt>f32(${Lv})-.75){ let lf=${x(o.leaves ?? 1)}; pos+=gauss3(u)*.018*lf; w+=lf*.7; } w*=${L(o, 0.5)};`, { n: o.n ?? 3e6, strands: 9000, label: 'tree' })
}
/** Burst of hair / spikes from a core of radius `core` to `r`. `curl` bends them in the flow, `vary` length variation, `gravity` pulls the tips, `flat` 0..1 squashes into a disc. */
export const hair = (o: Base & { strands?: number; r?: X; core?: X; curl?: X; vary?: X; gravity?: X; speed?: X; flat?: X } = {}): Form => lib(`
  let d0=onSphere(fract(vec2f(f32(id)*.7548776662,f32(id)*.5698402910)+h.xy*.02)); let d=normalize(d0*vec3f(1.,1.-${x(o.flat ?? 0)}*.97,1.)); let ln=1.-${x(o.vary ?? 0.55)}*h.z*h.z*1.2; let c0=${x(o.core ?? 0.05)}; let R=${x(o.r ?? 0.92)}; let s=v*ln; var p=d*(c0+(R-c0)*s);
  let cu=${x(o.curl ?? 0.35)}; p+=curl(d*1.3+vec3f(0.,T*${x(o.speed ?? 0.15)},s*.7))*cu*.3*s*s; p+=noise3(d*3.+vec3f(s*2.,h.w*.6,0.))*cu*.12*s; p.y-=${x(o.gravity ?? 0)}*s*s; pos=p; w=${L(o, 0.55)}*(.35+1.1*h.w)*(.06+v*1.5)*(1.-.6*v);`, { n: o.n ?? 2.4e6, strands: o.strands ?? 5000, label: 'hair' })
/** Terrain of scan lines. `y` can be a WGSL height expression of tx, tz; default ridged mountains scrolling with T. */
export const terrain = (o: Base & { lines?: number; size?: X; height?: X; freq?: X; speed?: X; at?: X; y?: X } = {}): Form => lib(`
  let N=f32(strands); let Z=${x(o.size ?? 2.6)}; let sp=T*${x(o.speed ?? 0.15)}; let dl=2.*Z/N; let off=fract(sp/dl)*dl; let k=floor(sp/dl); let z=Z-1.-(f32(id)*dl+(dl-off)); let xx=(v*2.-1.)*Z; let tx=xx*${x(o.freq ?? 1)}; let tz=(-f32(id)+k-0.)*dl*${x(o.freq ?? 1)};
  let tz1=-(f32(id)-k)*dl*${x(o.freq ?? 1)}-0.*tz; let m=ridged(vec3f(tx*.8,3.7,tz1*.8),5); let hy=${o.y !== undefined ? x(o.y) : 'pow(max(0.,m-.32)*1.65,1.5)'}; pos=vec3f(xx,${x(o.at ?? -0.55)}+hy*${x(o.height ?? 0.9)},z); w=${L(o, 0.75)}*(.25+hy*1.6)*ss(0.,.12,(f32(id)+1.-off/dl)/N)*ss(0.,.35,1.-(f32(id)+1.-off/dl)/N)*(1.-ss(.6,1.,abs(xx)/Z));`, { n: o.n ?? 2.6e6, strands: o.lines ?? 240, label: 'terrain' })
/** Rain: `count` streaks falling with T, slanted by `wind`, in a box of `size`; `floor` adds splashes at that height. */
export const rain = (o: Base & { count?: number; speed?: X; length?: X; wind?: X; size?: V3; floor?: X; splash?: X } = {}): Form => lib(`
  let sz=${v3(o.size ?? [2.2, 2.4, 2])}; let sp=${x(o.speed ?? 3)}*(.75+.5*h.z); let cy=(h.y+T*sp/(2.*sz.y)); let k=floor(cy); let hh=h4(id,u32(i32(k))+9u); let y=sz.y*(1.-2.*fract(cy)); let ln=${x(o.length ?? 0.14)}*(.5+h.w); let xx=(hh.x*2.-1.)*sz.x; let zz=(hh.y*2.-1.)*sz.z; let wd=${x(o.wind ?? 0.18)}*(1.+.6*noise(vec3f(xx,T*.3,zz)));
  pos=vec3f(xx+wd*(sz.y-y)*0.-wd*(y-v*0.),y,zz); pos+=vec3f(-wd,1.,0.)*v*ln; w=${L(o, 0.9)}*(1.-v)*(.3+1.4*hh.z*hh.z); ${o.floor !== undefined ? `let fl=${x(o.floor)}; if(pos.y<fl){ w=0.; } if(u.w<${x(o.splash ?? 0.25)}){ let h5=h4(id*3u+7u,u32(i32(floor(T*2.5+h.x)))+3u); let ag=fract(T*2.5+h.x); let rr=.07*sqrt(ag); let hp=TAU*u.x; pos=vec3f((h5.x*2.-1.)*sz.x+rr*cos(hp),fl+(u.y*u.y)*.05*ag*(1.-ag)*4.*0.,(h5.y*2.-1.)*sz.z+rr*sin(hp)); w=.9*(1.-ag)*(1.-ag)*${x(o.lum ?? 1)}*.25; }` : ''}`, { n: o.n ?? 1.2e6, strands: o.count ?? 5000, label: 'rain' })
/** Drifting motes: `count` specks in a soft ball of radius `r`, carried by curl flow. */
export const dust = (o: Base & { count?: number; r?: X; speed?: X; flow?: X; size?: X } = {}): Form => lib(`
  let N=${o.count ?? 30000}u; let k=i%N; let hh=h4(k,61u); let h2=h4(k,62u); var p=gauss3(hh)*${x(o.r ?? 0.9)}*.55; let tt=T*${x(o.speed ?? 0.15)}; p+=curl(p*.9+vec3f(0.,tt,h2.x*.4))*${x(o.flow ?? 0.35)}*.6+vec3f(sin(tt*3.+h2.y*9.),cos(tt*2.3+h2.z*9.),sin(tt*2.7+h2.w*9.))*.03;
  pos=p+inBall(u.xyz)*${x(o.size ?? 0.0022)}; w=${L(o, 0.12)}*(.1+4.*pow(h2.w,8.));`, { n: o.n ?? 6e5, label: 'dust' })
/** Stars all around (`speed` 0 → fixed dome of radius `r`) or streaming past the camera along z when `speed` ≠ 0. `band` adds a milky way. */
export const starfield = (o: Base & { count?: number; r?: X; speed?: X; band?: X; size?: X } = {}): Form => {
  const fly = o.speed !== undefined && o.speed !== 0
  return lib(`let N=${o.count ?? 5000}u; let k=i%N; let hh=h4(k,71u); let h2=h4(k,72u); let mg=.03+pow(h2.x,14.)*9.;
  ${fly ? `let z=wrap1(hh.z*12.+T*${x(o.speed!)},0.,12.)-9.; pos=vec3f((hh.xy*2.-1.)*4.,z)+inBall(u.xyz)*.002; w=${L(o, 0.12)}*mg*ss(-9.,-6.,z)*3.;`
    : `var d=onSphere(hh.xy); let R=${x(o.r ?? 8)}; pos=d*R+inBall(u.xyz)*${x(o.size ?? 0.0025)}*R*(.6+min(mg,2.)*.35); w=${L(o, 0.28)}*mg; if(u.w<${x(o.band ?? 0.35)}){ let g=gauss3(h4(i,73u)); let an=TAU*q.x; d=normalize(vec3f(cos(an),.0,sin(an))+vec3f(0.,g.x*.1*(1.+.8*noise(vec3f(cs(an)*2.,1.))),0.)); let cl=fbm(d*5.,4)+.3*noise(d*14.); pos=rotX(rotZ(d,.6),.5)*R; w=${L(o, 1.6)}*max(0.,.32+cl*1.6)*(1.-.75*bump(g.x,noise(d*3.)*.7,.35)); }`}`, { n: o.n ?? 1e6, label: 'starfield' })
}
/** A city at night: street grid of lamps, lit windows on towers, streaming traffic. `size` half extent, `height` of the tallest, `blocks` per side. */
export const city = (o: Base & { size?: X; height?: X; blocks?: number; at?: X; traffic?: X } = {}): Form => {
  const B = o.blocks ?? 22
  return lib(`let N=${B}.; let Z=${x(o.size ?? 1.7)}; let cl=Z*2./N; let bk=vec2f(f32(i%${B}u),f32((i/${B}u)%${B}u)); let c=(bk+.5)*cl-Z; let hh=h4(i%${B * B}u,81u); let cen=exp(-dot(c,c)*1.5); let H=${x(o.height ?? 1.1)}*(.12+.88*hh.x*hh.x)*(.12+cen); let kd=h1(i^0x1234567u); let y0=${x(o.at ?? -0.5)}; var p=vec3f(0.);
  if(kd<.8){ let sd=u32(u.x*4.); let hw=cl*(.2+.14*hh.y); let hh2=h4(i,82u); let cols=6.; let rh=.016; let col0=floor(hh2.x*cols); let fl=floor(hh2.y*H/rh); let lit=h4(u32(col0)+u32(fl)*16u+sd*4096u,(i%${B * B}u)+83u); let e=((col0+.25+.5*hh2.z)/cols*2.-1.)*hw; let yy=(fl+.25+.45*hh2.w)*rh; let sg=select(-1.,1.,(sd&1u)==0u); p=select(vec3f(e,yy,sg*hw),vec3f(sg*hw,yy,e),sd>1u)+vec3f(c.x,0.,c.y); w=select(0.,.3+lit.y*lit.y*2.6,lit.x<.42)*(.5+.5*H/rh/40.); }
  else if(kd<.84){ let e=u32(u.x*4.); let hw=cl*(.2+.14*hh.y); let t=q.x*2.-1.; let sg=select(-1.,1.,(e&1u)==0u); p=select(vec3f(t*hw,H,sg*hw),vec3f(sg*hw,H,t*hw),e>1u)+vec3f(c.x,0.,c.y); w=.35; }
  else { let ln=floor(u.y*(N+1.)); let hl=h4(u32(ln)+u32(step(.5,u.x))*999u,84u); let car=fract(q.x+(T*${x(o.traffic ?? 0.04)}*(.5+hl.x))*select(-1.,1.,u.z<.5)); let dash=step(.55,noise(vec3f((q.x)*60.,ln*3.7,step(.5,u.x)*9.+floor(u.z*2.)))+.5); let s=(car*2.-1.)*Z; let off=(ln*cl-Z)+(u.z-.5)*.012; p=select(vec3f(s,0.,off),vec3f(off,0.,s),u.x>.5); w=(.25+1.6*dash)*(.4+hl.y); }
  pos=p+vec3f(0.,y0,0.); w*=${L(o, 1.1)}*(1.-ss(.7,1.05,length(p.xz)/Z));`, { n: o.n ?? 2.5e6, label: 'city' })
}
/**
 * Black hole: accretion disc whose far side is lensed over and under the shadow for the current camera, with a photon ring and Doppler beaming.
 * `rs` shadow scale, `inner`/`outer` disc radii, `tilt` radians.
 */
export const blackhole = (o: Base & { rs?: X; inner?: X; outer?: X; tilt?: X; speed?: X; beam?: X; bend?: X } = {}): Form => lib(`
  let rs=${x(o.rs ?? 0.16)}; let r0=${x(o.inner ?? 0.42)}; let r1=${x(o.outer ?? 0.98)}; let kd=h1(i^0x77777u); let ey=C.a.xyz; let D=length(ey); let fw=-ey/D;
  if(kd<.07){ let B=basis(fw); let an=TAU*q.x; let rr=rs*2.6*D/sqrt(max(.1,D*D-rs*rs*6.))*(1.+gauss2(u.xy).x*.006+.012*step(.7,u.z)); let c=cs(an); pos=B*vec3f(c*rr,0.); w=.8*(1.+.7*c.x); }
  else { let pr=max(1u,n/420u); let ring=f32((i/pr)%420u); let hr=h4(u32(ring),91u); let rn=pow((ring+u.x*u.x*.9)/420.,1.4); let r=mix(r0,r1,rn); let om=${x(o.speed ?? 0.35)}/pow(r,1.5); let an=TAU*q.x; let tex=.55+.8*noise(vec3f(cs(an-om*T*1.)*r*3.4,ring*.07))+.5*noise(vec3f(cs(an-om*T)*9.*r,ring*.2)); let ti=${x(o.tilt ?? 0.12)};
    var p=rotZ(vec3f(r*cos(an),(gauss2(u.yz).x)*.008*r,r*sin(an)),ti); let vel=rotZ(vec3f(-sin(an),0.,cos(an)),ti); let ds=dot(p-ey,fw); let lat=p-ey-fw*ds; let bt=length(lat); let dl=max(0.,ds-D); let tE2=${x(o.bend ?? 1)}*4.*rs*dl*D/ds; let sq=sqrt(bt*bt+4.*tE2*(ds/D)*1.); var nb=(bt+sq)*.5; w=1.; if(u.w<.22&&dl>0.){ nb=(bt-sq)*.5; w=1.; }
    let e=lat/max(bt,1e-4); let sh=rs*2.6; if(abs(nb)<sh&&dl>0.){ nb=sign(nb)*(sh+abs(sh-abs(nb))*.15); } pos=ey+fw*ds+e*nb; let dop=1./pow(max(.2,1.-${x(o.beam ?? 0.42)}*dot(vel,normalize(ey-p))),3.); w*=max(0.,tex)*(.35+.9*hr.x)*pow(r0/r,1.6)*1.5*ss(0.,.04,rn)*(1.-ss(.75,1.,rn))*dop; } w*=${L(o, 0.36)};`, { n: o.n ?? 3e6, label: 'blackhole' })
/** Filaments wandering through curl noise: smoke, silk, hair in water. `spread` size of the source, `length` of the path. */
export const smoke = (o: Base & { strands?: number; spread?: X; length?: X; freq?: X; speed?: X; rise?: X } = {}): Form => lib(`
  var p=gauss3(vec4f(h.xyz,.3))*vec3f(1.,.25,1.)*${x(o.spread ?? 0.12)}; p.y-=.8; let L0=${x(o.length ?? 1.7)}; let st=L0*v/14.; for(var j=0;j<14;j++){ let vv=curl(p*${x(o.freq ?? 2.2)}-vec3f(0.,T*${x(o.speed ?? 0.35)},0.)); p+=(vec3f(0.,${x(o.rise ?? 1)},0.)+vv*.8*ss(-.85,.4,p.y))*st; } pos=p; w=${L(o, 0.5)}*(.3+1.1*h.w)*(1.-v)*(.25+v);`, { n: o.n ?? 1.2e6, strands: o.strands ?? 1500, label: 'smoke' })
void curve
