'use strict';
// The pitch in real-time 3D. Everything on stage is a function of the step
// position t, so scrolling backwards un-breaks the signs and closes the gap.
// Only breathing, glances and the camera's slow drift use wall time.
window.Churro3D=function(canvas,opts){
  const T=THREE,clamp=n=>Math.min(1,Math.max(0,n)),ease=n=>n*n*(3-2*n),mix=(a,b,t)=>a+(b-a)*t;
  const phase=(n,a,b)=>ease(clamp((n-a)/(b-a))),hash=n=>{const s=Math.sin(n*127.1+11.7)*43758.5453;return s-Math.floor(s)};
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  renderer.toneMapping=T.NoToneMapping;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
  const scene=new T.Scene(),root=new T.Group();scene.add(root);
  const camera=new T.PerspectiveCamera(38,16/9,.1,400);

  // Soft boxes, built in code, baked once for every material.
  (function(){
    const room=new T.Scene();
    const add=(c,i,x,y,z,w,h,d)=>{const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshBasicMaterial({color:new T.Color(c).multiplyScalar(i)}));m.position.set(x,y,z);room.add(m)};
    const shell=new T.Mesh(new T.SphereGeometry(40,24,16),new T.MeshBasicMaterial({color:'#2a2019',side:T.BackSide}));room.add(shell);
    add('#fff4e6',9,0,14,4,16,.4,7);add('#ffd9b8',5,-14,6,2,.4,7,10);add('#ff9a52',5,12,4,-10,9,6,.4);add('#ffffff',3,8,5,13,8,4,.4);
    const gen=new T.PMREMGenerator(renderer);scene.environment=gen.fromScene(room,.03).texture;gen.dispose();
  })();
  const sun=new T.DirectionalLight('#fff1e0',2.6),rim=new T.DirectionalLight('#ff7a30',2.2),hemi=new T.HemisphereLight('#ffe9d6','#4a1c08',.35);
  sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);sun.shadow.radius=5;sun.shadow.bias=-.0006;sun.shadow.normalBias=.03;
  Object.assign(sun.shadow.camera,{left:-9,right:9,top:9,bottom:-9,near:1,far:34});sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun,sun.target,rim,rim.target,hemi);

  // Stage marks along the road.
  const L=.9,S=22,C=54,G=78,O1=100,O2=114,O3=128,Q=146,E=164;

  // ---------- sky and floor share one kind of daylight
  const U={uWave:{value:0},uOrigin:{value:new T.Vector2()},uSky:{value:0},uGapA:{value:new T.Vector2(L,0)},uGapB:{value:new T.Vector2(C,0)},uTrail:{value:new T.Vector2(0,0)},uMirror:{value:null},uRes:{value:new T.Vector2(1,1)},uGloss:{value:1}};
  const sky=new T.Mesh(new T.SphereGeometry(300,32,16),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms:U,
    vertexShader:'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 d;uniform float uSky;
    void main(){float y=normalize(d).y;vec3 n=mix(vec3(.032,.014,.007),vec3(.0028,.0026,.0024),smoothstep(0.,.3,y));
    vec3 day=mix(vec3(.93,.86,.78),vec3(.965,.955,.93),smoothstep(0.,.22,y));
    float k=smoothstep(-.06,.06,uSky*1.15-.06-max(y,0.));vec3 c=mix(n,day,k)+vec3(1.,.42,.12)*.5*k*(1.-k)*4.*step(.001,uSky);
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
    }`}));
  sky.frustumCulled=false;scene.add(sky);
  const JAG='float jag(float z){return sin(z*1.7)*.22+sin(z*4.3+1.)*.13+(fract(sin(floor(z*2.2)*12.9)*43758.5)-.5)*.3;}';
  const jag=z=>Math.sin(z*1.7)*.22+Math.sin(z*4.3+1)*.13;
  const floorMat=new T.MeshStandardMaterial({color:'#ffffff',roughness:.5,metalness:0,envMapIntensity:.25});
  floorMat.onBeforeCompile=s=>{
    Object.assign(s.uniforms,U);
    s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 wp;').replace('#include <project_vertex>','#include <project_vertex>\nwp=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
    varying vec3 wp;uniform float uWave,uSky,uGloss;uniform vec2 uOrigin,uGapA,uGapB,uTrail,uRes;uniform sampler2D uMirror;
    float day;float jag(float z){return sin(z*1.7)*.22+sin(z*4.3+1.)*.13;}`)
    .replace('#include <color_fragment>',`
    float ga=abs(wp.x-uGapA.x-jag(wp.z))-uGapA.y,gb=abs(wp.x-uGapB.x-jag(wp.z))-uGapB.y;
    if((uGapA.y>.001&&ga<0.)||(uGapB.y>.001&&gb<0.))discard;
    float od=distance(wp.xz,uOrigin);day=uWave<=0.?0.:1.-smoothstep(uWave-.7,uWave,od);
    diffuseColor.rgb=mix(vec3(.012,.0095,.008),vec3(.8,.765,.72),day);`)
    .replace('#include <opaque_fragment>',`
    outgoingLight=totalDiffuse;
    vec2 g=abs(fract(wp.xz-.5)-.5)/max(fwidth(wp.xz),vec2(1e-4));float grid=1.-min(min(g.x,g.y),1.);
    float far=distance(wp,cameraPosition);
    outgoingLight+=mix(vec3(.5,.15,.03),vec3(-.05,-.13,-.2),day)*grid*.5*(1.-smoothstep(6.,34.,far));
    vec3 mir=texture2D(uMirror,gl_FragCoord.xy/uRes).rgb;
    float fres=pow(1.-abs(dot(normalize(cameraPosition-wp),vec3(0.,1.,0.))),2.5);
    outgoingLight=mix(outgoingLight,mir,uGloss*mix(.2+.45*fres,.1+.25*fres,day));
    float heat=uWave>0.?exp(-pow((od-uWave)*1.3,2.)):0.;outgoingLight+=vec3(2.2,.75,.16)*heat;
    float lip=0.;if(uGapA.y>.001)lip+=exp(-ga*9.);if(uGapB.y>.001)lip+=exp(-gb*9.);outgoingLight+=vec3(1.6,.42,.07)*lip*(1.-day);
    if(uTrail.y>uTrail.x){float k=step(uTrail.x,wp.x)*step(wp.x,uTrail.y)*(1.-smoothstep(.07,.1,abs(wp.z)));outgoingLight=mix(outgoingLight,vec3(1.,.2,.025),k);}
    vec3 hz=mix(vec3(.032,.014,.007),vec3(.93,.86,.78),day);
    outgoingLight=mix(outgoingLight,hz,smoothstep(16.,85.,far));
    #include <opaque_fragment>`);
  };
  const floor=new T.Mesh(new T.PlaneGeometry(700,360),floorMat);
  floor.rotation.x=-Math.PI/2;floor.position.x=80;floor.receiveShadow=true;scene.add(floor);
  // The walls of the gap glow from below.
  const pitMat=new T.ShaderMaterial({side:T.DoubleSide,vertexShader:'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
    fragmentShader:`varying vec3 w;void main(){float d=clamp(-w.y/5.,0.,1.);float b=fract(sin(dot(floor(vec2(w.z*2.5,w.y*3.)),vec2(12.9,78.2)))*43758.5);
    vec3 c=mix(vec3(.05,.018,.008),vec3(.75,.13,.012),d*d*d)*(.55+.55*b);gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
    }`});
  const walls=[L,C].map(x=>[-1,1].map(side=>{const geo=new T.PlaneGeometry(60,5,240,1);geo.rotateY(Math.PI/2);geo.translate(0,-2.5,0);const p=geo.attributes.position;for(let i=0;i<p.count;i++)p.setX(i,jag(p.getZ(i)));const m=new T.Mesh(geo,pitMat);m.position.x=x;m.side=side;scene.add(m);return m}));
  const beds=[L,C].map(x=>{const m=new T.Mesh(new T.PlaneGeometry(14,60),pitMat);m.rotation.x=-Math.PI/2;m.position.set(x,-5,0);scene.add(m);return m});

  // ---------- cubes
  const cube=new T.RoundedBoxGeometry(1,1,1,1,.13);
  function cubes(n,material){
    const mesh=new T.InstancedMesh(cube,material,n);mesh.frustumCulled=false;mesh.castShadow=true;mesh.receiveShadow=true;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(n*3).fill(1),3);mesh.instanceColor.setUsage(T.DynamicDrawUsage);
    root.add(mesh);return mesh;
  }
  const glaze=new T.MeshPhysicalMaterial({roughness:.38,metalness:0,envMapIntensity:.62});
  const satin=new T.MeshStandardMaterial({roughness:.42,metalness:0,envMapIntensity:.6});
  const lin=h=>{const c=new T.Color(h);return [c.r,c.g,c.b]};
  const ink=['#000','#7c2408','#de470c','#ff6112','#ff7d2e','#ffc361','#fff1d2','#140b08','#5a1e0a'].map(lin);

  // ---------- Churro: the brand's sprite, painted into a volume
  const NX=64,NY=56,NZ=19,OZ=9,V=.052,vol=new Uint8Array(NX*NY*NZ),MAX=2600;
  const stride=[[0,0,12,36,9,40,16,36,21,44,32,38,25,41,34,38,33,46],[-2,-1,14,36,21,40,19,35,28,41,36,36,28,38,32,37,26,40],[-3,-1,17,35,27,40,22,34,32,42,40,33,34,37,36,34,29,36],[-2,0,19,36,27,46,21,35,32,42,43,32,41,38,39,34,34,37],[0,1,15,37,20,46,21,37,30,45,44,34,50,39,41,33,38,39],[1,2,12,38,13,46,18,38,23,46,43,37,49,45,43,34,50,39],[2,2,10,37,5,45,14,38,16,46,39,38,42,46,44,36,53,42],[2,1,10,36,3,40,11,38,9,46,35,38,35,46,43,38,49,46],[2,0,10,35,3,39,10,37,4,44,31,38,28,46,39,38,42,46],[1,-1,11,35,5,38,10,36,3,41,30,38,21,44,36,38,36,46]];
  const stand=[0,0,18,37,20,46,13,37,12,46,33,38,31,46,38,38,39,46],rearing=[2,0,21,38,22,46,16,37,14,46,36,25,31,32,42,22,40,30],leaping=[-6,-1,11,30,5,36,10,28,3,30,40,26,35,31,45,25,51,29];
  const tween=(a,b,t)=>t<=0?a:t>=1?b:a.map((x,i)=>mix(x,b[i],t));
  function ball(c,x,y,z,r){
    const r2=r*r,x0=Math.max(0,Math.ceil(x-r)),x1=Math.min(NX-1,Math.floor(x+r)),y0=Math.max(0,Math.ceil(y-r)),y1=Math.min(NY-1,Math.floor(y+r)),z0=Math.max(0,Math.ceil(z+OZ-r)),z1=Math.min(NZ-1,Math.floor(z+OZ+r));
    for(let k=z0;k<=z1;k++)for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++){const a=i-x,b=j-y,d=k-OZ-z;if(a*a+b*b+d*d<=r2)vol[(k*NY+j)*NX+i]=c}
  }
  function limb(c,x,y,z,X,Y,Z,r,e=r){const n=Math.ceil(Math.hypot(X-x,Y-y,Z-z)*1.2)+1;for(let i=0;i<=n;i++){const t=i/n;ball(c,mix(x,X,t),mix(y,Y,t),mix(z,Z,t),mix(r,e,t))}}
  // go: gallop 0..1, at: stride phase in strides, up: rearing, air: leap, turn: head yaw
  function sculpt(p){
    vol.fill(0);
    const f=((p.at%1)+1)%1*10,i=Math.floor(f),wave=p.wave,go=p.go;
    let q=tween(tween(stand,rearing,p.up),tween(stride[i],stride[(i+1)%10],f-i),go);q=tween(q,leaping,p.air);
    const hip=17+p.up*3,back=26+q[0],chest=35-p.up*4,sh=back-12*p.up-2*p.air+(1-go)*wave*.4;
    const poll=42+3*go-6*p.up+2*p.air+p.nod*.5,top=12+q[0]+q[1]+2*p.air+3*go-6*p.up-2*p.alert+(1-go)*wave*.4+p.nod*3;
    const cy=Math.cos(p.turn),sy=Math.sin(p.turn);
    for(let k=0;k<12;k++){
      const t=k/11,u=Math.max(go,p.up*.8,p.air),x=hip-4-k*mix(.64,1,u)+(1-go)*Math.sin(5*t+wave)*t,y=back-3+mix(15*t,-3*t,u)+Math.sin(p.at*6.28-4*t)*(1+t)*go,z=Math.sin(4*t+wave*1.5)*t*1.6;
      ball(5,x,y,z,2.5-1.1*t);ball(4,x,y+2,z,2.2-1*t);
    }
    const leg=(n,front,z)=>{
      const kx=q[n],ky=q[n+1],x=q[n+2],y=q[n+3],sx=front?chest:hip,s=front?sh:back,ex=front?sx-1:sx+2,ey=s+5;
      limb(3,sx,s,z*.7,ex,ey,z,3.6,front?2.5:3.1);limb(3,ex,ey,z,kx,ky,z,front?2:2.5,1.5);limb(3,kx,ky,z,x,y-2,z,1.45,1.3);ball(5,x,y-2.4,z,1.6);limb(8,x,y-.4,z,x+.9,y,z,1.5);
    };
    leg(2,false,-3.4);leg(6,false,3.4);leg(10,true,-3);leg(14,true,3);
    limb(3,hip,back,0,chest,sh,0,5.3,5.5);ball(3,hip,back,0,6.1);ball(3,chest-1,sh,0,6.3);
    const hx=poll,nx=poll-3;
    limb(3,chest,sh,0,nx,top+2,0,4.9,3.3);
    for(let k=0;k<8;k++){const t=k/7,x=mix(nx-1.5,chest-5,t),y=mix(top-2,sh-5,t),d=Math.sin(p.at*6.28-k*.8)*go+wave*.5*(1-go);limb(k%2?4:5,x,y,0,x-(3+k*.5)*(1+.55*go),y+(1-go)*(1.5+k*.25)+d,(k%2?1:-1)*(1-go)*1.2,1.5,1)}
    const at=(f,u,s)=>[hx+f*cy-s*sy,top+u,f*sy+s*cy];
    ball(3,...at(0,1,0),3.9);
    limb(3,...at(1,.6,0),...at(6.6,7,0),3.1,2.25);ball(4,...at(7,7.2,0),2);
    limb(6,...at(2.6,-1.6,0),...at(8,4.6,0),1.15,.95);
    for(const s of [-1,1]){
      limb(3,...at(-1,-2,s*1.9),...at(-.6,-6,s*2.2),1.45,.85);
      const e=at(2.2,.9,s*2.9);ball(7,e[0],e[1],e[2],1.12);
      const n=at(8.2,6.6,s*1.4);ball(1,n[0],n[1],n[2],.6);
    }
    limb(5,...at(-.5,-3,0),...at(3,-2.4,0),1.3,.9);
  }
  const horse=cubes(MAX,glaze),hp=new Float32Array(MAX*3);let hn=0;
  function skin(){
    let n=0;const c=horse.instanceColor.array,A=1,B=NX,D=NX*NY;
    for(let k=0;k<NZ;k++)for(let j=0;j<NY;j++){let o=(k*NY+j)*NX;for(let i=0;i<NX;i++,o++){
      const m=vol[o];if(!m)continue;
      if(i&&i<NX-1&&j&&j<NY-1&&k&&k<NZ-1&&vol[o-A]&&vol[o+A]&&vol[o-B]&&vol[o+B]&&vol[o-D]&&vol[o+D])continue;
      if(n>=MAX)break;
      hp[n*3]=(i-27)*V;hp[n*3+1]=(47.1-j)*V;hp[n*3+2]=(k-OZ)*V;
      const g=.93+.12*hash(i*7+j*13+k*31),K=ink[m];c[n*3]=K[0]*g;c[n*3+1]=K[1]*g;c[n*3+2]=K[2]*g;n++;
    }}
    hn=n;
  }
  const tmpM=new T.Matrix4(),tmpQ=new T.Quaternion(),tmpE=new T.Euler(),tmpP=new T.Vector3(),tmpS=new T.Vector3();
  function put(mesh,i,x,y,z,s,rx=0,ry=0,rz=0,sz=s){
    tmpM.compose(tmpP.set(x,y,z),tmpQ.setFromEuler(tmpE.set(rx,ry,rz)),tmpS.set(s,s,sz));tmpM.toArray(mesh.instanceMatrix.array,i*16);
  }
  const tint=(mesh,i,c,g=1)=>{const a=mesh.instanceColor.array;a[i*3]=c[0]*g;a[i*3+1]=c[1]*g;a[i*3+2]=c[2]*g};

  // Letters, rasterised once into cells.
  function letters(text,rows){
    const c=document.createElement('canvas'),x=c.getContext('2d',{willReadFrequently:true}),size=rows/.72;
    x.font='700 '+size*4+'px Geist';const w=Math.ceil(x.measureText(text).width/4*.96)+2;c.width=w*4;c.height=(rows+5)*4;
    x.font='700 '+size*4+'px Geist';x.letterSpacing='-.03em';x.fillText(text,2,rows*4);
    const d=x.getImageData(0,0,c.width,c.height).data,out=[];
    for(let j=0;j<rows+4;j++)for(let i=0;i<w;i++){let s=0;for(let b=0;b<4;b++)for(let a=0;a<4;a++)s+=d[((j*4+b)*c.width+i*4+a)*4+3];if(s>255*7.5)out.push([i-w/2+.5,rows-j-.5])}
    return out;
  }
  const M=1150,block=cubes(M,satin);
  let shapes;
  function makeShapes(){
    const sales=letters('€14.2M',15),loss=letters('€410,000',15),seven=letters('7%',21);
    sculpt({go:0,at:0,up:0,air:0,turn:0,nod:0,alert:0,wave:0});
    // A wall with exactly one opening.
    const hole=new Set(),size=2.15;
    for(let j=0;j<NY;j++)for(let i=0;i<NX;i++)for(let k=0;k<NZ;k++)if(vol[(k*NY+j)*NX+i]){for(let a=-1;a<2;a++)for(let b=-1;b<2;b++)hole.add(Math.floor((i+a)/size)+','+Math.floor((j+b)/size));break}
    const wall=[];
    for(let j=-5;j<22;j++)for(let i=-9;i<36;i++)if(!hole.has(i+','+j)){const x=((i+.5)*size-27.5)*V,y=(47.6-(j+.5)*size)*V;if(y>.02)wall.push([x,y])}
    shapes={sales,loss,seven,wall,ws:size*V};
  }
  const ORANGE=lin('#ff7a2c'),HOT=lin('#ff4a0a'),CREAM=lin('#fff0de'),PEACH=lin('#ffc9a0');

  // ---------- slabs that break
  function slab(lines,w,h,d,opt={}){
    const c=document.createElement('canvas');c.width=768;c.height=Math.round(768*h/w);const x=c.getContext('2d');
    x.fillStyle=opt.bg||'#17100c';x.fillRect(0,0,c.width,c.height);x.strokeStyle='#ff7a30';x.lineWidth=14;x.strokeRect(7,7,c.width-14,c.height-14);
    x.fillStyle='#fff6ea';x.textBaseline='middle';x.letterSpacing='-5px';
    const small=opt.small,size=opt.size||132;
    if(small){x.font='500 60px Geist';x.fillStyle='#ffae78';x.fillText(small,64,98);x.fillStyle='#fff6ea'}
    x.font='620 '+size+'px Geist';x.textAlign=small?'left':'center';
    const y0=small?c.height*.6:c.height/2;
    lines.forEach((s,i)=>x.fillText(s,small?60:c.width/2,y0+(i-(lines.length-1)/2)*size*1.04));
    const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
    const side=new T.MeshStandardMaterial({color:'#c9430c',roughness:.4,envMapIntensity:.6}),face=new T.MeshStandardMaterial({map:tex,roughness:.35,envMapIntensity:.25,emissive:'#ffffff',emissiveMap:tex,emissiveIntensity:.42});
    const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),[side,side,side,side,face,side]);mesh.castShadow=mesh.receiveShadow=true;root.add(mesh);
    const cols=14,rows=Math.round(14*h/w),data=x.getImageData(0,0,c.width,c.height).data,cells=[];
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){const px=Math.floor((i+.5)/cols*c.width),py=Math.floor((j+.5)/rows*c.height),o=(py*c.width+px)*4,edge=!i||!j||i===cols-1||j===rows-1;cells.push({x:((i+.5)/cols-.5)*w,y:(.5-(j+.5)/rows)*h,c:edge?HOT:data[o]>120?CREAM:hash(i+j*31)>.5?lin('#3a1a0d'):ORANGE})}
    return {mesh,cells,s:w/cols,d};
  }
  let signs,lyon,paris,shards;
  const SN=14*9*4;
  function makeSlabs(){
    signs=[['Not','consulting.'],['Not a','new CRM.'],['Not a','chatbot.']].map(a=>slab(a,3,1.95,.34));
    lyon=slab(['Fitted','23 Nov'],3.5,2.4,.55,{small:'Lyon says',size:140});paris=slab(['Send a van','1 Dec'],3.5,2.4,.55,{small:'Paris plan says',size:126});
    shards=cubes(SN,satin);
    for(const s of signs){s.legs=[-1,1].map(k=>{const m=new T.Mesh(new T.BoxGeometry(.12,1,.12),new T.MeshStandardMaterial({color:'#b23a0a',roughness:.5}));m.castShadow=true;root.add(m);m.off=k;return m})}
  }
  // Closed-form flight with one bounce: reversible, no simulation to drift.
  function fly(y0,vy,tau,r){
    const g=12,t1=(vy+Math.sqrt(vy*vy+2*g*Math.max(0,y0-r)))/g;if(tau<t1)return [y0+vy*tau-g*tau*tau/2,tau];
    const v=(g*t1-vy)*.34,t2=2*v/g,q=tau-t1;return [q<t2?r+v*q-g*q*q/2:r,Math.min(tau,t1+t2)];
  }
  function smash(s,base,tau,px,py,pz,push){
    const on=tau>0;s.mesh.visible=!on&&s.show;
    s.cells.forEach((c,j)=>{
      const i=base+j;if(!on||tau>4.5){put(shards,i,0,-50,0,0);return}
      const a=hash(i),b=hash(i+500),e=hash(i+900),size=s.s*(.62+.4*a);
      const vx=push[0]*(.35+a)+c.x*1.1,vy=push[1]*(.3+b)+c.y*.9,vz=push[2]*(e-.5)*2+(e-.5)*1.5,[y,m]=fly(py+c.y,vy,tau,size*.5);
      put(shards,i,px+c.x+vx*m*.8,y,pz+vz*m,size*(1-phase(tau,3.2,4.4)),m*(a-.5)*13,m*(b-.5)*11,m*(e-.5)*13,size*1.25);tint(shards,i,c.c);
    });
  }

  // ---------- gate, glass, coin
  const gate=new T.Group();root.add(gate);gate.position.x=G;
  const iron=new T.MeshStandardMaterial({color:'#e04c0c',roughness:.36,envMapIntensity:.8}),leafs=[];
  const box=(w,h,d,x,y,z,m=iron,to=gate)=>{const b=new T.Mesh(new T.BoxGeometry(w,h,d),m);b.position.set(x,y,z);b.castShadow=b.receiveShadow=true;to.add(b);return b};
  box(.8,7,.8,0,3.5,-4.2);box(.8,7,.8,0,3.5,4.2);box(.9,.8,9.6,0,7.1,0);
  for(const s of [-1,1]){const leaf=new T.Group();leaf.position.set(0,0,s*3.8);gate.add(leaf);for(let i=0;i<5;i++)box(.22,6.3,.66,0,3.25,-s*(.4+i*.75),iron,leaf);for(const y of [.9,3.3,5.9])box(.3,.22,3.75,0,y,-s*1.9,iron,leaf);leafs.push(leaf)}
  const loader=new T.TextureLoader();
  const pane=(file,w,h,x,y,z)=>{
    const g=new T.Group();g.position.set(x,y,z);g.rotation.y=-Math.PI/2;root.add(g);
    const tex=loader.load(opts.base+file,()=>{dirty=true});tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;
    const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex}));m.position.z=.07;g.add(m);
    const glass=new T.Mesh(new T.RoundedBoxGeometry(w+.22,h+.22,.12,2,.05),new T.MeshPhysicalMaterial({color:'#2a1208',roughness:.08,metalness:.2,clearcoat:1,envMapIntensity:1.2}));glass.castShadow=true;g.add(glass);return g;
  };
  let dirty=true;
  const PX=G+15,brain=pane('brain.jpg',6.6,3.145,PX,5.35,0),queue=pane('queue.jpg',6.6,3.558,PX,1.88,0);
  let coin;
  function makeCoin(){
    const c=document.createElement('canvas');c.width=c.height=512;const x=c.getContext('2d');
    x.fillStyle='#ff9a3c';x.fillRect(0,0,512,512);x.strokeStyle='#ffd79a';x.lineWidth=16;x.beginPath();x.arc(256,256,222,0,7);x.stroke();
    x.fillStyle='#5a1c05';x.font='700 250px Geist';x.letterSpacing='-14px';x.textAlign='center';x.textBaseline='middle';x.fillText('€1',250,272);
    const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
    const face=new T.MeshStandardMaterial({map:tex,roughness:.28,metalness:.25,envMapIntensity:.9}),rimM=new T.MeshStandardMaterial({color:'#e8660f',roughness:.25,metalness:.55,envMapIntensity:1.1});
    const geo=new T.CylinderGeometry(1.35,1.35,.26,64);const m=new T.Mesh(geo,[rimM,face,face]);m.rotation.set(Math.PI/2,Math.PI/2,0,'XYZ');m.castShadow=m.receiveShadow=true;
    coin=new T.Group();const inner=new T.Group();inner.add(m);coin.add(inner);coin.inner=inner;root.add(coin);
  }

  // ---------- screens built from him
  let screens=[],frameSpots=[];
  function setMedia(list){
    for(const s of screens)root.remove(s.mesh);screens=[];frameSpots=[];
    const n=list.length,w=[0,5.4,4.5,3.75][n],h=w*9/16,gap=.75;
    list.forEach((item,i)=>{
      const tex=item.video?new T.VideoTexture(item.media):new T.CanvasTexture(letterbox(item.media));tex.colorSpace=T.SRGBColorSpace;
      const mesh=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex}));
      const k=i-(n-1)/2,x=Q+k*(w+gap),z=Math.abs(k)*.55,ry=-k*.2;mesh.position.set(x,h/2+.62,z);mesh.rotation.y=ry;root.add(mesh);
      screens.push({mesh,media:item.media,w,h,item});
      const s=.135,cols=Math.round((w+s)/s),rows=Math.round((h+s)/s);
      for(let layer=0;layer<3;layer++){
        for(let a=0;a<=cols;a++)for(const b of [0,rows])frameSpots.push([x,h/2+.62,z,ry,(a/cols-.5)*(w+s),(b/rows-.5)*(h+s),(layer-1.4)*s]);
        for(let b=1;b<rows;b++)for(const a of [0,cols])frameSpots.push([x,h/2+.62,z,ry,(a/cols-.5)*(w+s),(b/rows-.5)*(h+s),(layer-1.4)*s]);
      }
      for(const a of [-.3,.3])for(let b=0;b<4;b++)for(let layer=0;layer<3;layer++)frameSpots.push([x,h/2+.62,z,ry,a*w,-h/2-.2-b*s,(layer-1.4)*s]);
    });
    if(!n){ // Nothing to show yet: he simply stays himself.
    }
    dirty=true;
  }
  function letterbox(img){const c=document.createElement('canvas');c.width=1280;c.height=720;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,1280,720);const k=Math.min(1280/img.naturalWidth,720/img.naturalHeight);x.drawImage(img,(1280-img.naturalWidth*k)/2,(720-img.naturalHeight*k)/2,img.naturalWidth*k,img.naturalHeight*k);return c}

  // ---------- direction: where he stands, where we stand
  // x, z, yaw | camera | target | fov
  const D=[
    {h:[-5.4,-1.6,-.35],c:[.2,1.25,10.8],l:[.35,2.5,-2],f:38},
    {h:[-6.1,-1.2,.1],c:[-2.2,3.9,10.6],l:[.1,1.55,-2.4],f:40},
    {h:[S-4.4,.2,-.15],c:[S-.4,1.0,10.6],l:[S+.6,2.1,0],f:39},
    {h:[S+13.2,0,-.5],c:[S+17.6,.75,6.6],l:[S+15.6,1.75,-.4],f:40},
    {h:[C-6.3,.4,-.2],c:[C-1.6,1.9,11.8],l:[C-1.2,2.15,0],f:38},
    {h:[C-5,.6,0],c:[C+1.4,1.2,10.4],l:[C-.75,1.75,0],f:38},
    {h:[PX-3,-4.7,-1.05],c:[PX-13,2.7,1.1],l:[PX,3.15,0],f:41},
    {h:[O1-2.2,0,-.45],c:[O1+1.3,1.1,9.4],l:[O1,1.95,0],f:38},
    {h:[O2,0,0],c:[O2-2.4,1.9,9.4],l:[O2,2.2,0],f:38},
    {h:[O3-3.2,.6,-.35],c:[O3+.9,1.6,12.4],l:[O3+.1,2.5,0],f:38},
    {h:[Q,0,-.6],c:[Q-.9,1.75,9.8],l:[Q,2.35,0],f:38},
    {h:[E,0,-1.05],c:[E+.6,1.2,7.4],l:[E,1.4,0],f:38}
  ];
  // While he runs: our place relative to him, and when he moves.
  const R=[null,
    {o:[2,1,8],m:[2,3],w:0},{o:[-4.6,.42,1.5],m:[0,.8],w:1,air:[.16,.52,2.6]},{o:[3.6,.5,4.6],m:[0,.82],w:.72},
    {o:[-3.2,2.6,4.4],m:[0,.85],w:.95},{o:[0,0,9],m:[.3,.6],w:0},{o:[-4.4,1.15,1],m:[.2,.86],w:1},
    {o:[4.8,.5,3.2],m:[0,.85],w:.95},{o:[-2.4,.38,3.6],m:[0,.86],w:.95},{o:[4.4,3.2,5],m:[0,.85],w:.9},
    {o:[1,1.4,7],m:[0,.6],w:.8},{o:[-3,2.2,6],m:[0,.6],w:.6}];
  const DUR=[0,4.3,1.9,2.6,1.9,2,3.4,1.7,1.9,1.9,2.4,2.4];
  const V3=()=>new T.Vector3(),cp=V3(),cl=V3(),off=V3(),hv=V3();
  let width=1,height=1,portrait=false,tier=0,mirror;
  const tiers=[{dpr:1.25,mirror:.4,shadow:1024},{dpr:1,mirror:.34,shadow:1024},{dpr:.85,mirror:.28,shadow:768},{dpr:.7,mirror:0,shadow:512},{dpr:.55,mirror:0,shadow:512}];
  function resize(w,h){
    width=w;height=h;portrait=w<=h;const q=tiers[tier];
    renderer.setPixelRatio(Math.min(devicePixelRatio||1,q.dpr));renderer.setSize(w,h,false);
    camera.aspect=w/h;renderer.getDrawingBufferSize(U.uRes.value);
    mirror?.dispose();mirror=new T.WebGLRenderTarget(Math.max(2,Math.round(w*(q.mirror||.01))),Math.max(2,Math.round(h*(q.mirror||.01))),{type:T.HalfFloatType});mirror.texture.colorSpace='';U.uMirror.value=mirror.texture;U.uGloss.value=q.mirror?1:0;
    if(sun.shadow.mapSize.x!==q.shadow){sun.shadow.mapSize.set(q.shadow,q.shadow);sun.shadow.map?.dispose();sun.shadow.map=null}
    dirty=true;
  }
  const state={};
  function render(t,now){
    const last=D.length-1,a=Math.min(last,Math.floor(t)),b=Math.min(last,a+1),u=t-a,A=D[a],B=D[b],r=R[b],sec=now/1000;
    // --- Churro
    const k=u?clamp((u-r.m[0])/(r.m[1]-r.m[0])):0,e=k*k*(3-2*k)*.55+k*.45;
    let x=mix(A.h[0],B.h[0],e),z=mix(A.h[1],B.h[1],e),yaw=mix(A.h[2],B.h[2],phase(k,.8,1))*(1-Math.sin(Math.PI*clamp(k))),y=0;
    const moving=u>0&&k>0&&k<1,dist=B.h[0]-A.h[0];
    let go=moving&&Math.abs(dist)>1.5?phase(k,0,.1)*(1-phase(k,.88,1)):0,air=0,up=0,alert=0,turn=0,nod=0;
    const span=(p,q)=>Math.sin(Math.PI*clamp((t-p)/(q-p)));
    if(r&&r.air&&u){const q=clamp((k-r.air[0])/(r.air[1]-r.air[0]));air=Math.sin(Math.PI*q);y=air*r.air[2];air=ease(clamp(air*1.7))}
    if(b===9&&u){z+=2.6*phase(k,0,.2)*(1-phase(k,.4,.75))}
    if(b===8&&u)z+=2.7*phase(k,.1,.4)*(1-phase(k,.82,1));
    if(b===3&&u){y+=.5*Math.sin(Math.PI*clamp((k-.08)/.16));air=Math.max(air,.6*Math.sin(Math.PI*clamp((k-.08)/.16)))}
    up=Math.max(span(.655,.86),span(4.44,4.78),span(8.96,9.0)*0);
    if(t>5&&t<5.2){const q=(t-5)/.2;air=Math.sin(Math.PI*q);y=air*1.1}
    // He brakes on his haunches.
    if(u&&b!==1&&b!==5)up=Math.max(up,.34*Math.sin(Math.PI*clamp((k-.86)/.14))*(k<1?1:0));
    const calm=1-clamp(go+up+air);
    const wave=Math.sin(sec*2.1),glance=Math.sin(sec*.55)*.5+Math.sin(sec*.23+1)*.5,shake=(sec%11)>10.3?Math.sin(sec*34)*.5:0;
    turn=calm*((glance>.25?phase(glance,.25,.55)*1.0:0)+shake);nod=calm*(glance<-.45?phase(-glance,.45,.8):0);
    if(t>last-.12)turn=mix(turn,.35,phase(t,last-.12,last));
    if(b===1&&t<.64&&t>.2)alert=1;
    const burst=screens.length?phase(t,9.62,9.97)*(1-phase(t,10.12,10.6)):0;
    const still=t>9.5&&t<10.75&&screens.length;
    if(still){x=t<10.02?mix(x,Q,1):mix(Q,E,phase(t,10.12,10.8));if(t<9.62)x=mix(A.h[0],B.h[0],e);yaw=0;go=0;up=0;y=0}
    sculpt({go,at:(x-A.h[0])/3.5+a*.3,up,air,turn:-turn,nod,alert,wave:still?0:wave});skin();
    const cs=Math.cos(yaw),sn=Math.sin(yaw),m=horse.instanceMatrix.array,vs=V*1.03;
    m.fill(0,0,hn*16);
    for(let i=0;i<hn;i++){
      const X=hp[i*3],Y=hp[i*3+1],Z=hp[i*3+2],o=i*16;let wx=x+X*cs+Z*sn,wy=y+Y,wz=z-X*sn+Z*cs,s=vs;
      if(burst>0&&frameSpots.length){
        const f=frameSpots[(i*7)%frameSpots.length],d=ease(clamp(burst*1.5-hash(i)*.5)),c=Math.cos(f[3]),q=Math.sin(f[3]),tx=f[0]+f[4]*c+f[6]*q,ty=f[1]+f[5],tz=f[2]-f[4]*q+f[6]*c,arc=Math.sin(Math.PI*d),an=hash(i+3)*6.28;
        wx=mix(wx,tx,d)+arc*Math.cos(an)*1.5;wy=Math.max(.05,mix(wy,ty,d)+arc*(1.1+Math.sin(an)*1.1));wz=mix(wz,tz,d)+arc*Math.sin(an*1.7)*1.6;s=mix(vs,.125,d);
        const ca=horse.instanceColor.array;for(let g=0;g<3;g++)ca[i*3+g]=mix(ca[i*3+g],ink[3][g],d*.8);
      }
      if(!burst){m[o]=cs*s;m[o+2]=-sn*s;m[o+5]=s;m[o+8]=sn*s;m[o+10]=cs*s}else{m[o]=m[o+5]=m[o+10]=s}
      m[o+12]=wx;m[o+13]=wy;m[o+14]=wz;m[o+15]=1;
    }
    horse.count=hn;horse.instanceMatrix.needsUpdate=horse.instanceColor.needsUpdate=true;

    // --- the number
    const cell=.125,hit=.665;let shown=0;
    if(t<2){
      const from=shapes.sales,to=shapes.loss,fall=clamp((t-.6)/(hit-.6)),sink=clamp((t-.735)/.16),n=Math.max(from.length,to.length);shown=n;
      const hover=1.55*phase(t,.06,.3)*(1-fall*fall),pit=-2.7*sink*sink,wob=t>hit&&t<.76?Math.sin((t-hit)*160)*(1-(t-hit)/.1)*.06:0;
      for(let i=0;i<n;i++){
        const f=from[i%from.length],g=to[i%to.length],q=ease(clamp((t-.05)/.2*1.6-hash(i)*.6)),arc=Math.sin(Math.PI*q);
        const X=L+mix(f[0],g[0],q)*cell,Y=mix(f[1],g[1],q)*cell,tilt=-.07*sink;
        const keep=q<1?(i<from.length?1:q):i<to.length?1:0;
        put(block,i,X+arc*(hash(i+9)-.5)*2,Y+hover+pit+wob+arc*hash(i+5)*1.6+(X-L)*tilt,-3+arc*(hash(i+2)-.5)*2,cell*.97*keep,arc*3,arc*4,0,cell*3*keep);
        tint(block,i,ORANGE,mix(.86,1.1,hash(i))*mix(1,.95,sink));if(q>.5)tint(block,i,HOT,mix(.9,1.25,hash(i)));
      }
    }else if(t>6.9&&t<10){
      const wall=shapes.wall,seven=shapes.seven,n=Math.max(wall.length,seven.length),ws=shapes.ws,c7=.15,rise=phase(t,7.1,7.75);shown=n;
      for(let i=0;i<n;i++){
        const f=wall[i%wall.length],g=seven[i%seven.length],q=ease(clamp((t-8.3)/.5*1.5-hash(i)*.5)),arc=Math.sin(Math.PI*q),d=ease(clamp(rise*1.6-hash(i+7)*.6));
        const s=mix(ws*.97*d,c7*.97,q),keep=q<1?(i<wall.length?1:0):i<seven.length?1:0,show=i<wall.length?1:q;
        const out=phase(t,9.25,9.6);
        put(block,i,mix(O2+f[0],O3+1.6+g[0]*c7,q),Math.max(.05,mix(f[1]+(1-d)*2.5,g[1]*c7,q)+arc*(.6+hash(i+5)*2.2)-out*0),mix(0,-.4,q)+arc*(hash(i+2)-.5)*3,s*(q<1?show:keep)*(1-out),arc*4,arc*3,0,mix(ws*2.2*d,c7*3.4,q)*(q<1?show:keep)*(1-out));
        tint(block,i,q>.5?HOT:PEACH,mix(.92,1.06,hash(i)));
      }
    }
    block.count=shown;block.visible=shown>0;block.instanceMatrix.needsUpdate=block.instanceColor.needsUpdate=true;

    // --- gaps
    const gapA=5.7*phase(t,hit,.8),gapB=t>3&&t<5?1.45*(1-phase(t,4.2,4.47)):0;
    U.uGapA.value.y=t<3?Math.max(gapA,t>hit?.05:0):0;U.uGapB.value.y=gapB;
    [U.uGapA.value.y,gapB].forEach((g,i)=>{walls[i].forEach(w=>{w.visible=g>.001;w.position.x=(i?C:L)+w.side*g});beds[i].visible=g>.001});

    // --- signs, slabs
    const ss=t>1&&t<4.6;
    signs.forEach((s,i)=>{
      const sx=S+(i-.05)*3.45-1.2,breakAt=2+[.2,.3,.4][i]*.82/.8,tau=(t-breakAt)*DUR[3];s.show=ss;
      s.mesh.position.set(sx,1.72,0);s.mesh.rotation.y=0;
      s.mesh.rotation.z=Math.sin(sec*1.2+i)*.008;smash(s,i*126,ss?tau:0,sx,1.72,0,[7.5,5.5,2.6]);
      for(const l of s.legs){l.visible=ss&&tau<=0;l.position.set(sx+l.off*.95,.4,0);l.scale.y=.8}
    });
    const cs2=t>3&&t<6,meet=t-4,slam=clamp(meet/.46)**2,kick=Math.sin(Math.PI*clamp((meet-.46)/.2))*.35,gx=mix(3.55,1.77,slam)+kick;
    const drop=1;lyon.show=paris.show=cs2;lyon.mesh.visible=cs2;
    lyon.mesh.position.set(C-gx,1.2+kick*.4,0);paris.mesh.position.set(C+gx,1.2+kick*.4,0);lyon.mesh.rotation.z=kick*.22;paris.mesh.rotation.z=-kick*.22;
    smash(paris,378,cs2?(t-5.035)*DUR[6]:0,C+1.77,1.2,0,[4.5,6.5,4]);
    shards.visible=t>2&&t<6.6;shards.instanceMatrix.needsUpdate=shards.instanceColor.needsUpdate=shards.visible;

    // --- daylight
    const dawn=clamp((t-5.06)/.4),day=phase(t,5.2,5.46);
    U.uOrigin.value.set(C+.2,5.4);U.uWave.value=dawn?dawn**2.4*330+dawn*8:0;U.uSky.value=phase(t,5.28,5.56);
    if(t>=5.9)U.uWave.value=1e4;
    sun.intensity=mix(2.9,3.1,day);rim.intensity=mix(2.6,.3,day);hemi.intensity=mix(.3,.75,day);scene.environmentIntensity=mix(.85,1,day);

    // --- gate and product
    const gs=t>4.9&&t<7.6;gate.visible=gs;const open=phase(t,5.52,5.74);leafs[0].rotation.y=open*1.75;leafs[1].rotation.y=-open*1.75;
    brain.visible=queue.visible=t>5.2&&t<7.4;
    // --- coin
    coin.visible=t>6.2&&t<8.5;const c=clamp((t-6.42)/.5),land=clamp((t-6.78)/.22);
    const cy=c<.72?1.35+7*(1-(c/.72)**2):1.35+.55*Math.abs(Math.sin((c-.72)/.28*Math.PI))*(1-c)*3;
    coin.position.set(O1+1.5,cy,0);coin.rotation.y=(1-ease(c))*18-.28+(c===1?Math.sin(sec*.9)*.16:0);coin.rotation.z=Math.sin(land*14)*(1-land)*.12;
    U.uTrail.value.set(O1-2.1,t>6.95&&t<9.6?(t>=9?O3+60*phase(t,9,9.5):x):0);

    // --- screens
    screens.forEach((s,i)=>{const on=phase(t,9.86,9.99)*(1-phase(t,10.06,10.2));s.mesh.visible=on>.01;if(on>.01&&s.item.video&&s.media.readyState>=2&&s.media.paused)s.mesh.material.map.needsUpdate=true;s.mesh.scale.set(1,Math.max(.001,on),1)});

    // --- camera: one shot
    const w=u?Math.sin(Math.PI*clamp(u))**1.15*r.w:0,s=u?ease(clamp(u)):0;
    cp.set(mix(A.c[0],B.c[0],s),mix(A.c[1],B.c[1],s),mix(A.c[2],B.c[2],s));cl.set(mix(A.l[0],B.l[0],s),mix(A.l[1],B.l[1],s),mix(A.l[2],B.l[2],s));
    hv.set(x,y*.55,z);
    if(w){const W=ease(clamp(w*1.12));off.set(...r.o).add(hv);cp.lerp(off,W);off.copy(hv);off.y+=1.15;off.x+=.8;cl.lerp(off,W)}
    const hold=1-Math.sin(Math.PI*clamp(u));
    cp.x+=Math.sin(sec*.21)*.35*hold;cp.y+=Math.sin(sec*.29+1)*.13*hold;
    for(const [at,amp] of [[hit,.16],[4.46,.1],[5.04,.07],[6.79,.06]]){const q=(t-at)*DUR[Math.ceil(at)];if(q>0&&q<.5){const f=(1-q/.5)**2*amp;cp.y+=Math.sin(q*75)*f;cp.x+=Math.sin(q*61+1)*f*.6}}
    let fov=mix(A.f,B.f,s)+7*w;
    if(portrait){fov=mix(fov,64,.9);const pull=mix(1.72,1.05,w);cp.sub(cl).multiplyScalar(pull).add(cl);cp.y=Math.max(.35,cp.y)}
    cp.y=Math.max(.3,cp.y);camera.fov=fov;camera.position.copy(cp);camera.lookAt(cl);camera.updateProjectionMatrix();camera.updateMatrixWorld();
    const fx=mix(x,cl.x,.6);sun.target.position.set(fx,0,0);sun.position.set(fx-4.5,11,7.5);rim.target.position.set(fx,1,0);rim.position.set(fx+5,4,-8);
    sky.position.copy(cp);
    // The glossy floor sees the same stage, upside down.
    if(tiers[tier].mirror){
      const hide=[floor,...walls.flat(),...beds,...(t>.74&&t<2?[block]:[])],vis=hide.map(o=>o.visible);hide.forEach(o=>o.visible=false);
      root.scale.y=-1;renderer.setRenderTarget(mirror);renderer.render(scene,camera);renderer.setRenderTarget(null);root.scale.y=1;hide.forEach((o,i)=>o.visible=vis[i]);
    }
    renderer.shadowMap.needsUpdate=true;renderer.render(scene,camera);
    state.day=day;state.burst=burst;
    return state;
  }
  // Give up resolution before giving up smoothness.
  let slow=0,fast=0,lastAt=0;
  function pace(now){
    const d=now-lastAt;lastAt=now;if(d<=0||d>250)return;
    slow=slow*.96+(d>20.5?1:0)*.04;
    if(slow>.55&&tier<tiers.length-1){tier++;slow=0;resize(width,height)}
  }
  function label(i){const s=screens[i];off.set(0,-s.h/2-.5,0);s.mesh.scale.y=1;s.mesh.updateMatrixWorld();off.applyMatrix4(s.mesh.matrixWorld).project(camera);return [(off.x+1)/2*width,(1-off.y)/2*height]}
  const ray=new T.Raycaster();
  function pick(px,py){ray.setFromCamera(new T.Vector2(px/width*2-1,1-py/height*2),camera);const h=ray.intersectObjects(screens.map(s=>s.mesh).filter(m=>m.visible))[0];return h?screens.find(s=>s.mesh===h.object).item:null}
  makeShapes();makeSlabs();makeCoin();
  return {render,resize,pace,setMedia,label,pick,get tier(){return tier},set tier(v){tier=v;resize(width,height)},get count(){return hn},info:renderer.info,D,R};
};
