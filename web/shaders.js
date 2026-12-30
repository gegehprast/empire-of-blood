'use strict';
// The look of the game. Surface numbers match the constants in src/geo.blood.
const NOISE = `
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float hash3(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float noise3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
float fbm3(vec3 p){ return noise3(p)*.55+noise3(p*2.1+7.)*.28+noise3(p*4.3+3.)*.17; }`;

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;
`;
const WORLD = `
uniform mat4 uView; uniform vec3 uEye; uniform float uTime, uSize, uNight;
uniform vec3 uSun, uSunCol, uSky, uGround;
uniform highp sampler2D uFog;`;
const LIGHT = `
uniform mat4 uLight; uniform sampler2DShadow uShadow; uniform float uTexel;
uniform vec4 uLampAt[24]; uniform vec3 uLampCol[24]; uniform int uLamps;
float shadow(vec3 p, vec3 n){
  vec4 q=uLight*vec4(p+n*.09,1.); vec3 s=q.xyz*.5+.5;
  if(s.x<0.||s.y<0.||s.x>1.||s.y>1.||s.z>1.) return 1.;
  float a=hash(gl_FragCoord.xy)*6.283; float c=cos(a),d=sin(a); mat2 r=mat2(c,d,-d,c); float t=0.;
  vec2 k[6]=vec2[6](vec2(.0,.45),vec2(.9,.1),vec2(-.7,.65),vec2(-.6,-.75),vec2(.55,-.8),vec2(-.1,1.35));
  for(int i=0;i<6;i++) t+=texture(uShadow,vec3(s.xy+r*k[i]*uTexel*1.5,s.z-.0012));
  return t/6.; }
vec3 lit(vec3 p, vec3 n, vec3 base, float rough, float metal, float ao, float through){
  vec3 v=normalize(uEye-p); float nv=max(dot(n,v),.03);
  vec3 f0=mix(vec3(.035),base,metal); vec3 dif=base*(1.-metal);
  float sh=shadow(p,n); float nl=dot(n,uSun);
  vec3 h=normalize(v+uSun); float nh=max(dot(n,h),0.), a=rough*rough, d=nh*nh*(a*a-1.)+1.;
  float ggx=a*a/(3.14*d*d+1e-5); float g=.25/mix(nv,1.,a*.5+.2);
  vec3 fr=f0+(1.-f0)*pow(1.-max(dot(h,v),0.),5.);
  float wrap=clamp((nl+through)/(1.+through),0.,1.);
  vec3 c=uSunCol*sh*(dif*wrap+min(ggx*g,8.)*fr*max(nl,0.));
  float up=n.y*.5+.5; vec3 amb=mix(uGround,uSky,up)*ao;
  vec3 r=reflect(-v,n); vec3 env=mix(uGround*.6,uSky*1.5,smoothstep(-.4,.7,r.y))*ao;
  c+=dif*amb+env*(f0+(1.-f0)*pow(1.-nv,5.)*(1.-rough))*mix(1.,.55,rough)*(1.+metal*1.4);
  for(int i=0;i<uLamps;i++){ vec3 l=uLampAt[i].xyz-p; float q=dot(l,l), R=uLampAt[i].w; if(q>R*R) continue;
    float fall=1.-q/(R*R); fall*=fall; l*=inversesqrt(q+.01); vec3 hh=normalize(v+l); float s=pow(max(dot(n,hh),0.),mix(90.,8.,rough));
    c+=uLampCol[i]*fall/(1.+q*.12)*(dif*max(dot(n,l)*.75+.25,0.)*mix(1.,ao,.6)+f0*s*(1.-rough)*2.); }
  return c; }
vec3 veil(vec3 c, vec3 p){
  vec2 f=texture(uFog,p.xz/uSize).rg; float g=dot(c,vec3(.3,.55,.15));
  c=mix(mix(vec3(g),c,.35)*vec3(.40,.43,.52),c,f.g);
  float m=fbm(p.xz*.12+uTime*.02); vec3 dark=vec3(.006,.006,.009)*(.4+m*1.8);
  c=mix(dark,c,smoothstep(.02,.75,f.r));
  float d=length(uEye-p); float haze=1.-exp(-max(d-45.,0.)*.012);
  return mix(c,uSky*.5+uSunCol*.03,haze*.7); }`;

const GROUND = `
uniform highp sampler2D uHeights; uniform float uSize;
float ground(vec2 p){ vec2 q=clamp(p,vec2(0.),vec2(uSize-.001)); ivec2 i=ivec2(q); vec2 f=q-vec2(i);
  float a=texelFetch(uHeights,i,0).r,b=texelFetch(uHeights,i+ivec2(1,0),0).r,c=texelFetch(uHeights,i+ivec2(0,1),0).r,d=texelFetch(uHeights,i+ivec2(1,1),0).r; return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }`;

const MODEL_VS = depthOnly => HEAD + NOISE + GROUND + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec3 aCol; layout(location=3) in vec2 aMat; layout(location=4) in vec3 aBone;
layout(location=5) in vec4 iAt; layout(location=6) in vec4 iPose; layout(location=7) in vec4 iTint; layout(location=8) in vec4 iMore;
uniform mat4 uView; uniform highp sampler2D uBones; uniform float uTime;
out vec3 vObj, vWorld, vNor, vCol; flat out vec2 vMat; out float vShade; flat out vec4 vTint, vMore; flat out vec3 vFlags;
mat3x4 boneAt(float b,int row){ int x=int(b+.5)*3; return mat3x4(texelFetch(uBones,ivec2(x,row),0),texelFetch(uBones,ivec2(x+1,row),0),texelFetch(uBones,ivec2(x+2,row),0)); }
void main(){
  vec3 p=aPos,n=aNor; int row=int(iPose.y);
  if(row>=0){ mat3x4 m=boneAt(aBone.x,row); if(aBone.z>0.) m=m*(1.-aBone.z)+boneAt(aBone.y,row)*aBone.z; p=vec4(aPos,1.)*m; n=vec4(aNor,0.)*m; }
  float s=iPose.x, c=cos(iAt.w), d=sin(iAt.w); mat3 r=mat3(c,0.,-d, 0.,1.,0., d,0.,c);
  vec3 w=r*(p*s);
  if(aMat.x==14.){ // Grass: every blade stands on the ground below it, and only its upper part gives way to the wind.
    vec2 at=w.xz+iAt.xz; float h=max(w.y,0.), g=sin(uTime*1.4+at.x*.35+at.y*.27)+.4*sin(uTime*2.7+at.x*1.1-at.y*.6);
    w.y+=ground(at)-iAt.y; w.xz+=vec2(.8,.45)*g*h*h*.35; }
  else if(iMore.x>0.){ float h=max(p.y,0.); float g=sin(uTime*1.3+iAt.x*.35+iAt.z*.27)+.5*sin(uTime*2.9+iAt.x*.9+p.x); w.xz+=vec2(.8,.45)*g*h*h*.0045*iMore.x; if(aMat.x==6.) w+=.025*iMore.x*sin(uTime*4.+aPos.yzx*9.); }
  if(aMat.x==9. && row<0){ w+=.05*sin(uTime*3.+aPos.x*3.+aPos.y*1.7+iAt.x)*n; }
  w+=iAt.xyz; vObj=aPos; vWorld=w; vNor=r*n; vCol=aCol; vMat=vec2(aMat.x,0.); vShade=aMat.y; vTint=iTint; vMore=iMore; vFlags=vec3(iPose.z,iPose.w,s);
  gl_Position=uView*vec4(w,1.); }`;

// Anything built rises from the ground; anything slain crumbles away.
const CUT = `
  if(vFlags.y<1. && vMore.w>0. && vObj.y>vFlags.y*vMore.w+.12*noise3(vObj*3.)) discard;
  if(vTint.a<1. && noise3(vObj*7.)>vTint.a) discard;
  if(vMat.x==6. && noise3(vObj*13.)<.36) discard;`;

const DEPTH_FS = HEAD + NOISE + `
in vec3 vObj, vWorld, vNor, vCol; flat in vec2 vMat; in float vShade; flat in vec4 vTint, vMore; flat in vec3 vFlags;
void main(){ ${CUT} }`;

const MODEL_FS = HEAD + NOISE + WORLD + LIGHT + `
in vec3 vObj, vWorld, vNor, vCol; flat in vec2 vMat; in float vShade; flat in vec4 vTint, vMore; flat in vec3 vFlags;
layout(location=0) out vec4 o;
void main(){ ${CUT}
  float m=vMat.x; vec3 q=vObj, n=normalize(vNor), c=vCol; vec3 v=normalize(uEye-vWorld); if(dot(n,v)<0.) n=-n;
  float row_=vFlags.z>0.?vMore.w<0.?1.:-1.:-1.; float ao=vShade, rough=.85, metal=0., through=0.; vec3 glow=vec3(0.); vec3 bump=vec3(0.);
  float big=fbm3(q*1.7), fine=fbm3(q*11.);
  if(m==0.||m==9.){ if(m==9.) c=vTint.rgb; float w=sin((q.x+q.z)*150.)*sin(q.y*150.); float fo=noise3(q*vec3(13.,2.5,13.)); c*=.38+big*.45+fine*.28+w*.04+fo*.32; rough=.92; bump=vec3(noise3(q*vec3(16.,5.,16.))-.5)*.5; }
  else if(m==1.){ float sc=noise3(q*vec3(60.,14.,60.)); c*=.5+fine*.5+sc*.25; metal=.88; rough=.36+big*.3+sc*.15; float ln=abs(fract(q.y*5.5)-.5); if(row_>=0.) c*=mix(.45,1.,smoothstep(.0,.07,ln)); c=mix(c,c*vec3(.55,.36,.24),smoothstep(.62,.8,fbm3(q*5.+3.))*.6); bump=vec3(noise3(q*24.)-.5)*.22; }
  else if(m==2.){ // Coursed masonry.
    vec3 a=abs(vNor); vec2 uv=a.y>.75?q.xz:vec2(a.x>a.z?q.z:q.x,q.y); vec2 s=vec2(.62,.31); vec2 g=uv/s; g.x+=.5*mod(floor(g.y),2.)+hash(vec2(floor(g.y),3.))*.3;
    vec2 id=floor(g), f=fract(g); vec2 e=min(f,1.-f)*s; float joint=smoothstep(.012,.04,min(e.x,e.y)+noise(uv*9.)*.012);
    float tone=hash(id+floor(q.z*.0)); c*=(.62+tone*.36+fine*.4)*mix(.42,1.,joint); c*=.72+big*.55; c=mix(c,c*vec3(.75,.85,.62),smoothstep(.55,.8,fbm3(q*.9+9.))*.5);
    bump=vec3(noise3(q*13.)-.5)*.55+(1.-joint)*.15; rough=.93; }
  else if(m==3.||m==12.){ float gr=noise3(q*vec3(18.,2.2,18.)); c*=.5+gr*.7+big*.25; if(m==12.) bump=vec3(noise3(q*vec3(15.,3.,15.))-.5)*1.5; else bump=vec3(gr-.5)*.5; rough=.9; }
  else if(m==4.){ float r=q.y*4.6; vec2 g=vec2((abs(vNor.x)>abs(vNor.z)?q.z:q.x)*3.6+.5*mod(floor(r),2.),r); vec2 f=fract(g); float edge=smoothstep(0.,.22,f.y)*smoothstep(0.,.07,min(f.x,1.-f.x));
    c*=(.55+hash(floor(g))*.65)*mix(.4,1.1,edge)*(.75+big*.5); bump=vec3(0.,-(f.y-.5)*.35,0.); rough=.62+fine*.3; }
  else if(m==5.){ float fl=.85+.15*sin(uTime*7.+vMore.z*9.+q.x*3.)*sin(uTime*3.1+q.y*4.); glow=c*mix(1.3,3.4,uNight)*fl*(.7+.5*fine); c*=.2; }
  else if(m==6.){ c*=.6+big*.5+fine*.4; through=.55; rough=.78; n=normalize(n+(vec3(noise3(q*8.),noise3(q*8.+5.),noise3(q*8.+9.))-.5)*1.1); }
  else if(m==7.){ float s=noise3(q*vec3(42.,9.,42.)); c*=.5+s*.75+big*.3; bump=vec3(s-.5)*1.1; rough=.88; through=.2; }
  else if(m==8.){ float ve=smoothstep(.0,.09,abs(fbm3(q*5.+4.)-.5)); c*=(.42+big*.5+fine*.32)*mix(.72,1.,ve); rough=.58; through=.2; bump=(vec3(noise3(q*19.),noise3(q*19.+4.),noise3(q*19.+8.))-.5)*.7; }
  else if(m==10.){ rough=.08; glow=c*.25; }
  else if(m==11.){ vec3 g=q*vec3(7.5,7.5,6.); vec3 id=floor(g); float d=9.,d2=9.; for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){ vec3 k=id+vec3(x,y,z); float l=length(g-k-vec3(hash3(k),hash3(k+7.),hash3(k+13.))); if(l<d){d2=d;d=l;}else if(l<d2)d2=l; }
    float e=smoothstep(0.,.25,d2-d); c*=(.35+.8*e)*(.7+big*.7); rough=.42+.3*(1.-e); bump=vec3(d-.5)*.7; }
  else if(m==13.){ float l=fbm3(q*vec3(2.,5.,2.)); c*=.45+l*.75+fine*.35; bump=(vec3(noise3(q*6.),noise3(q*6.+4.),noise3(q*6.+8.))-.5)*1.1; rough=.95; c=mix(c,vec3(.10,.12,.05),smoothstep(.55,.75,fbm3(q*1.1+2.))*max(vNor.y,0.)*.8); }
  else if(m==14.){ c*=(.45+big*.5)*mix(.3,1.,ao); through=.5; rough=.9; }
  n=normalize(n+bump*.5);
  // Snow settles on what faces the sky; vampire ground sickens what grows on it.
  if(vMore.y>0.){ float g=dot(c,vec3(.33)); c=mix(c,m==6.||m==14.?vec3(g*.9,g*.30,g*.26):c*vec3(.8,.66,.66),vMore.y*.85); }
  c*=mix(.5,1.,ao); vec3 col=lit(vWorld,n,c,rough,metal,ao,through)+glow;
  float rim=pow(1.-max(dot(n,v),0.),3.5); col+=(uSunCol*.35+uSky)*rim*.15*ao;
  if(vFlags.x>0.) col=mix(col,vec3(1.5,.12,.06),vFlags.x*.45); else if(vFlags.x<0.) col+=vec3(.25,.5,1.)*-vFlags.x*rim*2.;
  o=vec4(veil(col,vWorld),1.); }`;

// The same, where WORLD has already declared uSize.
const GROUND_HERE = GROUND.replace('uniform float uSize;', '');

const TERRAIN_VS = HEAD + GROUND + `
layout(location=0) in vec2 aCell; uniform mat4 uView; out vec3 vWorld;
void main(){ vWorld=vec3(aCell.x,ground(aCell),aCell.y); if(aCell.x<=0.||aCell.y<=0.||aCell.x>=uSize||aCell.y>=uSize) vWorld.y-=6.; gl_Position=uView*vec4(vWorld,1.); }`;

const TERRAIN_FS = HEAD + NOISE + WORLD + LIGHT + GROUND_HERE + `
in vec3 vWorld; layout(location=0) out vec4 o;
uniform sampler2D uSplatA, uSplatB; uniform highp usampler2D uLand; uniform vec4 uOwner[17]; uniform float uSpread[17];
void main(){
  vec2 p=vWorld.xz; vec2 w=p+(vec2(noise(p*.7),noise(p*.7+31.))-.5)*1.6; vec4 a=texture(uSplatA,w/uSize), b=texture(uSplatB,w/uSize);
  float hx=ground(p+vec2(.6,0.))-ground(p-vec2(.6,0.)), hz=ground(p+vec2(0.,.6))-ground(p-vec2(0.,.6));
  vec3 n=normalize(vec3(-hx/1.2,1.,-hz/1.2));
  float big=fbm(p*.11), mid=fbm(p*.63+9.), fine=fbm(p*3.7), grit=noise(p*17.);
  vec3 blade=mix(vec3(.052,.066,.021),vec3(.115,.105,.042),mid*.75+big*.5-.2)*(.6+fine*.85);
  vec3 meadow=mix(blade,vec3(.14,.10,.055)*(.6+fine*.7),smoothstep(.56,.72,mid*.6+big*.5));
  vec3 wood=mix(vec3(.036,.047,.018),vec3(.075,.057,.030),smoothstep(.4,.65,mid))*(.55+fine*.95);
  vec3 snow=mix(vec3(.62,.67,.76),vec3(.45,.50,.60),smoothstep(.35,.7,mid))*(.86+fine*.24); snow=mix(snow,vec3(.12,.10,.085)*(.6+fine),smoothstep(.60,.74,mid*.7+big*.45));
  vec3 ash=mix(vec3(.052,.046,.044),vec3(.092,.074,.062),mid)*(.5+fine);
  float t=a.r+a.g+a.b+a.a+1e-4; vec3 c=(meadow*a.r+wood*a.g+snow*a.b+ash*a.a)/t;
  // The land each spot belongs to, and how near its border is.
  uint land=texelFetch(uLand,ivec2(clamp(p,vec2(0.),vec2(uSize-1.))),0).r; float edge=b.b*8.; vec4 own=uOwner[land];
  float rot=uSpread[land]*smoothstep(0.,2.5,edge+ (mid-.5)*2.); rot=mix(rot,0.,a.b*.25);
  float vein=1.-smoothstep(0.,.055,abs(fbm(p*.42+3.)-.5)); vec3 blight=mix(vec3(.034,.024,.023),vec3(.066,.043,.037),fine*.5+mid*.5)*(.72+grit*.28);
  c=mix(c,blight,rot*.82);
  float road=smoothstep(.25,.7,b.r+(fine-.5)*.5); vec3 dirt=mix(vec3(.105,.080,.055),vec3(.17,.135,.098),fine)*(.75+grit*.35); c=mix(c,mix(dirt,dirt*vec3(.52,.42,.42),rot),road*.85);
  float slope=1.-n.y; float rock=smoothstep(.16,.34,slope+b.g*.35+(fine-.5)*.12); vec3 cliff=mix(vec3(.082,.075,.068),vec3(.17,.157,.142),fbm(vec2(p.x+p.y,vWorld.y*3.2)*.9))*(.55+fine*.8);
  cliff=mix(cliff,snow*.8,a.b*smoothstep(.62,.8,n.y)*.8); c=mix(c,cliff,rock);
  float wet=smoothstep(.9,.05,vWorld.y+.55); c*=mix(1.,.42,wet);
  float e=.35; vec3 bump=vec3(fbm((p+vec2(e,0.))*3.7)-fine,0.,fbm((p+vec2(0.,e))*3.7)-fine); n=normalize(n-bump*(.7-.35*a.b)*vec3(1.,0.,1.));
  float ao=.82+.18*fine; float rough=mix(.95,.35,wet*.8);
  vec3 col=lit(vWorld,n,c,rough,0.,ao,0.);
  col+=vec3(.55,.02,.012)*vein*rot*(1.-road)*(1.-rock)*(.16+.28*uNight)*(.6+.4*sin(uTime*.9+p.x*.4+p.y*.3));
  if(own.a>0.&&edge<2.2){ // A dyed line, only where the neighbour is someone else.
    float other=0.; for(int i=0;i<8;i++){ float g=float(i)*.7854; vec4 q=uOwner[texelFetch(uLand,ivec2(clamp(p+vec2(cos(g),sin(g))*2.6,vec2(0.),vec2(uSize-1.))),0).r]; other=max(other,step(.01,distance(q.rgb,own.rgb))); }
    float wide=max(fwidth(edge),.02), l=(1.-smoothstep(.10,.10+wide*1.5,abs(edge-1.1)))*other, haze=smoothstep(2.2,.6,edge)*other; col=mix(col,own.rgb*(.10+.12*dot(uSunCol,vec3(.33))+.12*uNight),l*.75+haze*.13); }
  o=vec4(veil(col,vWorld),1.); }`;

const WATER_VS = HEAD + `layout(location=0) in vec2 aCell; uniform mat4 uView; uniform float uLevel; out vec3 vWorld; void main(){ vWorld=vec3(aCell.x,uLevel,aCell.y); gl_Position=uView*vec4(vWorld,1.); }`;
const WATER_FS = HEAD + NOISE + WORLD + LIGHT + GROUND_HERE + `
in vec3 vWorld; layout(location=0) out vec4 o;
float wave(vec2 p){ return fbm(p*.55+vec2(uTime*.10,uTime*.06))+.5*fbm(p*1.7-vec2(uTime*.17,-uTime*.12)); }
void main(){ vec2 p=vWorld.xz; float deep=vWorld.y-ground(p); if(deep<-.02) discard;
  float h=wave(p); vec3 n=normalize(vec3(h-wave(p+vec2(.25,0.)),.42,h-wave(p+vec2(0.,.25)))); vec3 v=normalize(uEye-vWorld);
  float f=.03+.97*pow(1.-max(dot(n,v),0.),4.); vec3 r=reflect(-v,n); vec3 sky=mix(uSky*1.1,uSky*2.2+uSunCol*.06,smoothstep(0.,1.,r.y));
  vec3 c=mix(vec3(.010,.022,.026)*(uSky*6.+uSunCol*.5),sky,f); c+=uSunCol*pow(max(dot(r,uSun),0.),160.)*3.*shadow(vWorld,vec3(0.,1.,0.));
  for(int i=0;i<uLamps;i++){ vec3 l=uLampAt[i].xyz-vWorld; float q=dot(l,l); c+=uLampCol[i]*pow(max(dot(r,normalize(l)),0.),40.)*1.4/(1.+q*.05); }
  float foam=smoothstep(.34,.0,deep+(noise(p*3.+uTime*.4)-.5)*.3); c=mix(c,(uSky*1.6+uSunCol*.4)*.5,foam*.45);
  o=vec4(veil(c,vWorld),smoothstep(-.02,.75,deep)*.55+.4*smoothstep(-.02,.12,deep)); }`;

// Marks lying on the ground: rings, blood, footprints of buildings to come.
const DECAL_VS = HEAD + GROUND + `
layout(location=0) in vec2 aCorner; layout(location=1) in vec4 iAt; layout(location=2) in vec4 iCol; layout(location=3) in vec4 iKind;
uniform mat4 uView; out vec2 vUv; out vec3 vWorld; flat out vec4 vCol, vKind;
void main(){ float c=cos(iAt.w),s=sin(iAt.w); vec2 q=mat2(c,s,-s,c)*(aCorner*iAt.z); vec2 p=iAt.xy+q; vUv=aCorner; vCol=iCol; vKind=iKind; vWorld=vec3(p.x,ground(p)+.05,p.y); gl_Position=uView*vec4(vWorld,1.); gl_Position.z-=.0006*gl_Position.w; }`;
const DECAL_FS = HEAD + NOISE + WORLD + `
in vec2 vUv; in vec3 vWorld; flat in vec4 vCol, vKind; layout(location=0) out vec4 o;
void main(){ float r=length(vUv), k=vKind.x, a=0.; vec3 c=vCol.rgb; float lum=.45+dot(uSunCol+uSky,vec3(.33))*.35;
  if(k<.5){ float w=.11/max(vKind.z,.5); a=smoothstep(1.-w*1.6,1.-w,r)*smoothstep(1.,1.-w*.6,r)+.05*smoothstep(1.,.2,r); lum=.62-.2*uNight; }
  else if(k<1.5){ float g=atan(vUv.y,vUv.x); float e=.55+.35*noise(vec2(g*2.2+vKind.y*9.,vKind.y*31.))+.22*noise(vUv*7.+vKind.y*17.)-.2; a=smoothstep(e,e-.16,r); float drops=smoothstep(.72,.78,noise(vUv*11.+vKind.y*23.))*smoothstep(1.,.6,r); a=max(a,drops*.8); c=mix(c,c*.35,smoothstep(e-.3,e,r)); lum=dot(uSunCol*.6+uSky,vec3(.33))+.05; }
  else if(k<2.5){ float t=vKind.y; float q=mix(1.,.25,t); a=(smoothstep(q-.16,q-.05,r)*smoothstep(q+.03,q-.03,r))*(1.-t); }
  else if(k<3.5){ float g=atan(vUv.x,-vUv.y)/6.2832+.5; float w=.16/max(vKind.z,.5); a=smoothstep(1.-w*1.5,1.-w,r)*smoothstep(1.,1.-w*.4,r)*(g<vKind.y?1.:.18); lum=.7-.2*uNight; }
  else if(k<4.5){ vec2 e=abs(vUv); float b=max(e.x,e.y); a=.30*step(b,1.)+.7*smoothstep(.90,.95,b)*step(b,1.); vec2 g=abs(fract(vUv*vKind.z*.5)-.5); a+=.12*step(.46,max(g.x,g.y)); }
  else if(k<5.5){ a=(1.-smoothstep(.2,1.,r+noise(vUv*4.+vKind.y*9.)*.35)); lum=dot(uSunCol*.6+uSky,vec3(.33)); }
  else { float s=vKind.y; float g=atan(vUv.y,vUv.x); float star=abs(fract((g+uTime*.4)/1.2566)-.5)*2.; a=smoothstep(.9,.94,r)*smoothstep(1.,.97,r)+smoothstep(.66,.69,r)*smoothstep(.73,.70,r)+smoothstep(.06,.0,abs(r-(.35+.55*star)))*.8+.25*smoothstep(1.,.0,r); lum=1.6; }
  a*=vCol.a; vec2 f=texture(uFog,vWorld.xz/uSize).rg; a*=(k==1.||k==5.)?f.r*mix(.6,1.,f.g):1.; if(a<.004) discard; o=vec4(c*lum,a); }`;

const SPARK_VS = HEAD + `
layout(location=0) in vec2 aCorner; layout(location=1) in vec4 iAt; layout(location=2) in vec4 iCol; layout(location=3) in vec4 iKind;
uniform mat4 uView; uniform vec3 uRight, uUp; out vec2 vUv; flat out vec4 vCol, vKind; out vec3 vWorld;
void main(){ float c=cos(iKind.y),s=sin(iKind.y); vec2 q=mat2(c,s,-s,c)*(aCorner*vec2(iKind.z,1.)); vWorld=iAt.xyz+(uRight*q.x+uUp*q.y)*iAt.w; vUv=aCorner; vCol=iCol; vKind=iKind; gl_Position=uView*vec4(vWorld,1.); }`;
// Colour comes out premultiplied, so smoke and light share one draw.
const SPARK_FS = HEAD + NOISE + `
in vec2 vUv; in vec3 vWorld; flat in vec4 vCol, vKind; uniform highp sampler2D uFog; uniform float uSize; uniform vec3 uSky, uSunCol; layout(location=0) out vec4 o;
void main(){ float r=length(vUv); if(r>1.) discard; float k=vKind.x; float f=texture(uFog,vWorld.xz/uSize).g; if(f<.05) discard; vec3 c=vCol.rgb; float a=vCol.a*f;
  if(k<.5){ float n=noise(vUv*2.6+vKind.w*19.)*.7+noise(vUv*6.+vKind.w*7.)*.3; a*=smoothstep(1.,.1,r+n*.45-.2); c*=uSky*2.+uSunCol*.45+.03; o=vec4(c*a,a); }
  else if(k<1.5){ float g=exp(-r*r*5.)-.0067; o=vec4(c*g*a*3.,0.); }
  else if(k<2.5){ a*=smoothstep(1.,.75,r); c*=uSky*1.5+uSunCol*.5+.04; o=vec4(c*a,a); }
  else if(k<3.5){ float n=noise(vUv*3.+vec2(0.,vKind.w*30.)); float g=smoothstep(1.,.15,r+n*.55); o=vec4(mix(c,c*vec3(1.4,1.7,2.4),g*g)*g*a*2.2,a*g*.25); }
  else { float g=smoothstep(1.,.0,abs(vUv.y))*smoothstep(1.,.2,abs(vUv.x)); o=vec4(c*g*a*2.,g*a*.3); } }`;

const BAR_VS = HEAD + `
layout(location=0) in vec2 aCorner; layout(location=1) in vec4 iAt; layout(location=2) in vec4 iCol; uniform mat4 uView; uniform vec2 uPixel; out vec2 vUv; flat out vec4 vCol; flat out float vFull;
void main(){ vec4 p=uView*vec4(iAt.xyz,1.); vec2 half_=vec2(iCol.a,2.6*uPixel.y/uPixel.x*0.+2.6); p.xy+=aCorner*half_*uPixel*p.w; p.z=-p.w*.999; vUv=aCorner*.5+.5; vCol=iCol; vFull=iAt.w; gl_Position=p; }`;
const BAR_FS = HEAD + `in vec2 vUv; flat in vec4 vCol; flat in float vFull; layout(location=0) out vec4 o;
void main(){ vec2 px=vec2(1./(vCol.a*2.),1./5.2); if(vUv.x<px.x||vUv.x>1.-px.x||vUv.y<px.y||vUv.y>1.-px.y){ o=vec4(0.,0.,0.,.85); return; } vec3 c=vCol.rgb*(.65+.5*vUv.y); o=vUv.x<vFull?vec4(c,1.):vec4(.03,.02,.02,.8); }`;

const FULL_VS = HEAD + `out vec2 vUv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); vUv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;
const DOWN_FS = HEAD + `in vec2 vUv; uniform sampler2D uTex; uniform vec2 uStep; uniform float uCut; layout(location=0) out vec4 o;
void main(){ vec3 c=texture(uTex,vUv+uStep*vec2(-1,-1)).rgb+texture(uTex,vUv+uStep*vec2(1,-1)).rgb+texture(uTex,vUv+uStep*vec2(-1,1)).rgb+texture(uTex,vUv+uStep*vec2(1,1)).rgb; c*=.25; if(uCut>0.){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(uCut,uCut*2.6,l); c=min(c,vec3(12.)); } o=vec4(c,1.); }`;
const UP_FS = HEAD + `in vec2 vUv; uniform sampler2D uTex; uniform vec2 uStep; layout(location=0) out vec4 o;
void main(){ vec3 c=texture(uTex,vUv).rgb*4.; c+=(texture(uTex,vUv+vec2(uStep.x,0.)).rgb+texture(uTex,vUv-vec2(uStep.x,0.)).rgb+texture(uTex,vUv+vec2(0.,uStep.y)).rgb+texture(uTex,vUv-vec2(0.,uStep.y)).rgb)*2.;
 c+=texture(uTex,vUv+uStep).rgb+texture(uTex,vUv-uStep).rgb+texture(uTex,vUv+uStep*vec2(1,-1)).rgb+texture(uTex,vUv+uStep*vec2(-1,1)).rgb; o=vec4(c/16.,1.); }`;
const FINAL_FS = HEAD + NOISE + `in vec2 vUv; uniform sampler2D uTex, uBloom; uniform float uTime, uNight, uExposure, uPlain; layout(location=0) out vec4 o;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){ vec4 s=texture(uTex,vUv); vec3 c=s.rgb+texture(uBloom,vUv).rgb*(1.-uPlain)*.6; c*=uExposure; c=aces(c);
  float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,.82); c=mix(c,c*c*(3.-2.*c),.32); c*=mix(vec3(1.02,1.,.96),vec3(.95,.99,1.07),uNight*(1.-l));
  c=pow(c,vec3(1./2.2)); if(uPlain<.5){ vec2 q=vUv-.5; c*=1.-dot(q,q)*.62; c+=(hash(gl_FragCoord.xy+fract(uTime)*91.)-.5)*.022; } o=vec4(c,uPlain>.5?s.a:1.); }`;
