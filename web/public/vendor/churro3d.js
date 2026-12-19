'use strict';
// The pitch in real-time 3D. Everything on stage is a function of the step
// position t, so scrolling backwards un-breaks the signs and closes the gap.
// Only breathing, glances and the camera's slow drift use wall time.
window.Churro3D=function(canvas,opts){
  const T=THREE,clamp=n=>Math.min(1,Math.max(0,n)),ease=n=>n*n*(3-2*n),mix=(a,b,t)=>a+(b-a)*t;
  const phase=(n,a,b)=>ease(clamp((n-a)/(b-a))),hash=n=>{const s=Math.sin(n*127.1+11.7)*43758.5453;return s-Math.floor(s)};
  const renderer=new T.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance'});
  renderer.toneMapping=T.NoToneMapping;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;renderer.shadowMap.autoUpdate=false;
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
  sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);sun.shadow.radius=3;sun.shadow.bias=-.0006;sun.shadow.normalBias=.03;
  Object.assign(sun.shadow.camera,{left:-9,right:9,top:9,bottom:-9,near:1,far:34});sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun,sun.target,rim,rim.target,hemi);

  // Stage marks along the road.
  const L=.9,W=27,S=52,G=86,PX=99,K=118,O1=142,O2=156,O3=170,Q=188,E=206;

  // ---------- sky and floor share one kind of daylight
  const U={uWave:{value:0},uOrigin:{value:new T.Vector2()},uSky:{value:0},uGapA:{value:new T.Vector2(L,0)},uGapB:{value:new T.Vector2(-900,0)},uTrail:{value:new T.Vector2(0,0)},uRow:{value:new T.Vector4()},uBlob:{value:new T.Vector3()}};
  const sky=new T.Mesh(new T.SphereGeometry(300,32,16),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms:U,
    vertexShader:'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 d;uniform float uSky;
    void main(){float y=normalize(d).y;vec3 n=mix(vec3(.0125,.0062,.0035),vec3(.0028,.0026,.0024),smoothstep(0.,.3,y));
    vec3 day=mix(vec3(.80,.69,.585),vec3(.955,.94,.91),smoothstep(0.,.22,y));
    float k=smoothstep(-.06,.06,uSky*1.15-.06-max(y,0.));vec3 c=mix(n,day,k)+vec3(1.,.42,.12)*.5*k*(1.-k)*4.*step(.001,uSky);
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
    }`}));
  sky.frustumCulled=false;scene.add(sky);
  const JAG='float jag(float z){return sin(z*1.7)*.22+sin(z*4.3+1.)*.13+(fract(sin(floor(z*2.2)*12.9)*43758.5)-.5)*.3;}';
  const jag=z=>Math.sin(z*1.7)*.22+Math.sin(z*4.3+1)*.13;
  const floorMat=new T.MeshLambertMaterial({color:'#ffffff'});
  floorMat.onBeforeCompile=s=>{
    Object.assign(s.uniforms,U);
    s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 wp;').replace('#include <project_vertex>','#include <project_vertex>\nwp=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
    varying vec3 wp;uniform float uWave,uSky;uniform vec4 uRow;uniform vec2 uOrigin,uGapA,uGapB,uTrail;uniform vec3 uBlob;
    float day;float jag(float z){return sin(z*1.7)*.22+sin(z*4.3+1.)*.13;}`)
    .replace('#include <color_fragment>',`
    float ga=abs(wp.x-uGapA.x-jag(wp.z))-uGapA.y,gb=abs(wp.x-uGapB.x-jag(wp.z))-uGapB.y;
    if((uGapA.y>.001&&ga<0.)||(uGapB.y>.001&&gb<0.))discard;
    float od=distance(wp.xz,uOrigin);day=uWave<=0.?0.:1.-smoothstep(uWave-.7,uWave,od);
    diffuseColor.rgb=mix(vec3(.016,.0115,.009),vec3(.60,.56,.51),day);`)
    .replace('#include <opaque_fragment>',`
    
    float far=distance(wp,cameraPosition);
    float near=length((wp.xz-uBlob.xy)*vec2(.62,1.25));outgoingLight*=1.-uBlob.z*exp(-near*near*1.6);
    float row=length(vec2(max(abs(wp.x-uRow.x)-uRow.y,0.)*.9,(wp.z-uRow.z)*1.5));outgoingLight*=1.-uRow.w*exp(-row*row*1.8);
    float fres=pow(1.-abs(dot(normalize(cameraPosition-wp),vec3(0.,1.,0.))),4.);outgoingLight+=fres*mix(vec3(.035,.015,.007),vec3(.05,.035,.02),day);
    float heat=uWave>0.?exp(-pow((od-uWave)*1.3,2.)):0.;outgoingLight+=vec3(2.2,.75,.16)*heat;
    float lip=0.;if(uGapA.y>.001)lip+=exp(-ga*9.);if(uGapB.y>.001)lip+=exp(-gb*9.);outgoingLight+=vec3(1.6,.42,.07)*lip*(1.-day);
    if(uTrail.y>uTrail.x){float k=step(uTrail.x,wp.x)*step(wp.x,uTrail.y)*(1.-smoothstep(.07,.1,abs(wp.z)));outgoingLight=mix(outgoingLight,vec3(1.,.2,.025),k);}
    vec3 hz=mix(vec3(.0125,.0062,.0035),vec3(.80,.69,.585),day);
    outgoingLight=mix(outgoingLight,hz,smoothstep(16.,85.,far));
    #include <opaque_fragment>`);
  };
  const floor=new T.Mesh(new T.PlaneGeometry(700,360),floorMat);
  floor.rotation.x=-Math.PI/2;floor.position.x=100;floor.receiveShadow=true;scene.add(floor);
  // The walls of the gap glow from below.
  const pitMat=new T.ShaderMaterial({side:T.DoubleSide,vertexShader:'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
    fragmentShader:`varying vec3 w;void main(){float d=clamp(-w.y/5.,0.,1.);float b=fract(sin(dot(floor(vec2(w.z*2.5,w.y*3.)),vec2(12.9,78.2)))*43758.5);
    vec3 c=mix(vec3(.05,.018,.008),vec3(.75,.13,.012),d*d*d)*(.55+.55*b);gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
    }`});
  const walls=[L].map(x=>[-1,1].map(side=>{const geo=new T.PlaneGeometry(60,5,240,1);geo.rotateY(Math.PI/2);geo.translate(0,-2.5,0);const p=geo.attributes.position;for(let i=0;i<p.count;i++)p.setX(i,jag(p.getZ(i)));const m=new T.Mesh(geo,pitMat);m.position.x=x;m.side=side;scene.add(m);return m}));
  const beds=[L].map(x=>{const m=new T.Mesh(new T.PlaneGeometry(14,60),pitMat);m.rotation.x=-Math.PI/2;m.position.set(x,-5,0);scene.add(m);return m});

  // ---------- cubes
  // Share every vertex that can be shared: a cube is 24 of them, not 132.
  function pack(pos,nor,col){
    const seen=new Map(),P=[],N=[],C=[],index=[];
    for(let i=0;i<pos.length;i+=3){
      const p=pos.slice(i,i+3),n=nor.slice(i,i+3),c=col?col.slice(i,i+3):[],k=[...p,...n,...c].map(v=>Math.round(v*1e3)).join();
      let at=seen.get(k);if(at===undefined){at=P.length/3;seen.set(k,at);P.push(...p);N.push(...n);C.push(...c)}index.push(at);
    }
    const g=new T.BufferGeometry(),A=(n,a)=>g.setAttribute(n,new T.Float32BufferAttribute(a,3));A('position',P);A('normal',N);if(col)A('color',C);g.setIndex(index);return g;
  }
  const cube=(()=>{
    const h=.5,q=.39,pos=[],nor=[],k=1/Math.sqrt(3);
    const V=(x,y,z,n)=>{pos.push(x,y,z);nor.push(...n)};
    const at=(a,i,j,sa,si,sj)=>{const p=[0,0,0];p[a]=sa*h;p[i]=si*q;p[j]=sj*q;return p};
    const nrm=a=>{const l=Math.hypot(...a);return a.map(v=>v/l)};
    const tri=(p,n)=>{const [a,b,c]=p,u=b.map((v,i)=>v-a[i]),w=c.map((v,i)=>v-a[i]),x=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]],m=[0,1,2].map(i=>a[i]+b[i]+c[i]),o=x[0]*m[0]+x[1]*m[1]+x[2]*m[2]>0?[0,1,2]:[0,2,1];for(const i of o)V(...p[i],n[i])};
    const quad=(p,n)=>{tri([p[0],p[1],p[2]],[n[0],n[1],n[2]]);tri([p[0],p[2],p[3]],[n[0],n[2],n[3]])};
    for(let a=0;a<3;a++){const i=(a+1)%3,j=(a+2)%3;
      for(const s of [-1,1]){const n=[0,0,0];n[a]=s;quad([at(a,i,j,s,-1,-1),at(a,i,j,s,1,-1),at(a,i,j,s,1,1),at(a,i,j,s,-1,1)],[n,n,n,n]);
        for(const r of [-1,1]){const m=[0,0,0];m[i]=r;quad([at(a,i,j,s,r,-1),at(a,i,j,s,r,1),at(i,j,a,r,1,s),at(i,j,a,r,-1,s)],[n,n,m,m])}}}
    for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])tri([[x*h,y*q,z*q],[x*q,y*h,z*q],[x*q,y*q,z*h]],[[x,0,0],[0,y,0],[0,0,z]]);
    return pack(pos,nor);
  })();
  function cubes(n,material){
    const mesh=new T.InstancedMesh(cube,material,n);mesh.frustumCulled=false;mesh.castShadow=true;mesh.receiveShadow=true;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(n*3).fill(1),3);mesh.instanceColor.setUsage(T.DynamicDrawUsage);
    root.add(mesh);return mesh;
  }
  const glaze=new T.MeshStandardMaterial({roughness:.38,metalness:0,envMapIntensity:.62});
  const satin=new T.MeshStandardMaterial({roughness:.42,metalness:0,envMapIntensity:.6});
  const matte=new T.MeshLambertMaterial({color:'#ffffff'});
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
    if(p.paw){q=q.slice();q[14]+=3*p.paw;q[15]-=5*p.paw;q[16]+=5*p.paw;q[17]-=9*p.paw}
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
      const e=at(2.2,.9,s*2.9);for(const i of [0,1])for(const j of [-1,0,1])ball(7,e[0]+i*cy,e[1]+j,e[2]+i*sy,.55);ball(6,e[0]+cy,e[1]-1,e[2]+sy+s*.2,.5);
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
    const sales=letters('€14.2M',15),loss=letters('€410,000',15),late=letters('€645,487',15),seven=letters('7%',21);
    sculpt({go:0,at:0,up:0,air:0,turn:0,nod:0,alert:0,wave:0});
    // A wall with exactly one opening.
    const hole=new Set(),size=2.15;
    for(let j=0;j<NY;j++)for(let i=0;i<NX;i++)for(let k=0;k<NZ;k++)if(vol[(k*NY+j)*NX+i]){for(let a=-1;a<2;a++)for(let b=-1;b<2;b++)hole.add(Math.floor((i+a)/size)+','+Math.floor((j+b)/size));break}
    const wall=[];
    for(let j=-5;j<22;j++)for(let i=-9;i<36;i++)if(!hole.has(i+','+j)){const x=((i+.5)*size-27.5)*V,y=(47.6-(j+.5)*size)*V;if(y>.02)wall.push([x,y])}
    shapes={sales,loss,late,seven,wall,ws:size*V};
  }
  const ORANGE=lin('#ff7a2c'),GOLD=lin('#ffd28a'),HOT=lin('#ff4a0a'),CREAM=lin('#fff0de'),PEACH=lin('#ffc9a0');

  // ---------- small voxel models, only their outer faces
  function model(cells,size){ // cells: [x,y,z,colour]
    const key=(x,y,z)=>x+','+y+','+z,on=new Set(cells.map(c=>key(c[0],c[1],c[2]))),pos=[],nor=[],col=[];
    for(const [x,y,z,h] of cells){const c=typeof h==='string'?lin(h):h;
      for(let a=0;a<3;a++)for(const s of [-1,1]){
        const d=[0,0,0];d[a]=s;if(on.has(key(x+d[0],y+d[1],z+d[2])))continue;
        const i=(a+1)%3,j=(a+2)%3,q=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([m,n])=>{const p=[x,y+.5,z];p[a]+=s*.5;p[i]+=m*.5;p[j]+=n*.5;return p});
        for(const k of s>0?[0,1,2,0,2,3]:[0,2,1,0,3,2]){pos.push(...q[k].map(v=>v*size));nor.push(...d);const g=.94+.1*hash(x*3+y*7+z*13);col.push(c[0]*g,c[1]*g,c[2]*g)}
      }}
    return pack(pos,nor,col);
  }
  const painted=new T.MeshStandardMaterial({vertexColors:true,roughness:.45,envMapIntensity:.6});
  function vanCells(){
    const out=[];
    for(let x=-8;x<8;x++)for(let y=2;y<10;y++)for(let z=-3;z<=3;z++){
      if(x>3&&y>6+(x<5?2:x<6?1:0)&&x>4)continue;
      const side=Math.abs(z)===3;let c='#fff1dc';
      if(y===4||y===5)c='#ff6a1a';if(x>2&&x<6&&y>=6&&y<=8&&side&&x<5)c='#2a1712';if(x>=4&&y>=6&&y<9&&Math.abs(z)<3)c='#2a1712';
      if(x===7&&y===3&&side)c='#ffe08a';if(x===-8&&y===4&&side)c='#c92a08';if(y===2)c='#3a1c10';
      if(y===9&&x<4)c='#fff8ea';out.push([x,y,z,c]);
    }
    for(const w of [-5,4])for(const z of [-3,3])for(let x=-1;x<=1;x++)for(let y=0;y<3;y++){if((x||0)&&y===3)continue;out.push([w+x,y,z+Math.sign(z)*.001|0||z,x===0&&y===1?'#d8cfc6':'#1b100c'])}
    const seen=new Map();for(const c of out)seen.set(c[0]+','+c[1]+','+c[2],c);return [...seen.values()];
  }
  function shopCells(){
    const out=[],add=(x,y,z,c)=>out.push([x,y,z,c]);
    for(let x=-13;x<=13;x++)for(let z=-7;z<=7;z++){
      add(x,0,z,'#8f3208');
      for(let y=1;y<17;y++){const back=z===-7,wall=Math.abs(x)===13;if(back||wall)add(x,y,z,back?'#ffd9b5':'#fff1dc')}
      add(x,17,z,'#fff1dc');
    }
    for(let x=-14;x<=14;x++)for(let k=0;k<5;k++)add(x,16-k+ (k?0:0),8+k,Math.floor((x+14)/3)%2?'#ff6a1a':'#fff6ea');
    for(let x=-9;x<=9;x++)for(let y=18;y<23;y++)if(y===18||y===22||Math.abs(x)===9)add(x,y,6,'#ff6a1a');
    return out;
  }
  function fridgeCells(){
    const out=[];
    for(let x=-4;x<=4;x++)for(let y=0;y<13;y++)for(let z=-3;z<=3;z++){
      const front=z===3;let c='#f4efe8';if(front&&Math.abs(x)<4&&y>1&&y<12)c=y%3===1?'#b9c9cc':'#e8fbff';if(front&&x===3&&y>4&&y<9)c='#5a6a6e';out.push([x,y,z,c]);
    }
    return out;
  }
  function spriteCells(id){
    const out=[],svg=document.querySelector('[data-animal="'+id+'"]');
    for(const p of svg.querySelectorAll('path')){const f=p.getAttribute('fill');for(const m of p.getAttribute('d').matchAll(/M(\d+) (\d+)h(\d+)v1/g))for(let i=0;i<+m[3];i++)for(let z=-1;z<=1;z++)out.push([+m[1]+i-8,15-+m[2],z,f])}
    return out;
  }
  const solid=(cells,size,mat=painted)=>{const m=new T.Mesh(model(cells,size),mat);m.castShadow=m.receiveShadow=true;root.add(m);return m};
  const VANS=48,vans=new T.InstancedMesh(model(vanCells(),.105),painted,VANS);vans.castShadow=vans.receiveShadow=true;vans.frustumCulled=false;root.add(vans);
  const shop=new T.Group();root.add(shop);
  const front=solid(shopCells(),.135),fridge=solid(fridgeCells(),.135,new T.MeshStandardMaterial({vertexColors:true,roughness:.3,emissive:'#cfeff5',emissiveIntensity:.28}));fridge.position.set(0,.135,-.2);
  const tick=solid([[-3,2],[-2,1],[-1,0],[0,1],[1,2],[2,3],[3,4]].flatMap(([x,y])=>[0,1].flatMap(a=>[0,1].map(z=>[x,y+a,z,'#35c26b']))),.135,new T.MeshStandardMaterial({vertexColors:true,roughness:.4,emissive:'#2bb35f',emissiveIntensity:.6}));tick.position.set(0,3.35,.75);
  shop.add(front,fridge,tick);
  const rooster=solid(spriteCells('reminders'),.1),bird=solid(spriteCells('dispatch'),.1);
  function van(i,x,y,z,yaw,s=1){tmpM.compose(tmpP.set(x,y,z),tmpQ.setFromEuler(tmpE.set(0,yaw,0)),tmpS.set(s,s,s));tmpM.toArray(vans.instanceMatrix.array,i*16)}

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
  let signs,towns,shards;
  const SN=14*9*3;
  function makeSlabs(){
    signs=[['Not','consulting.'],['Not a','new CRM.'],['Not a','chatbot.']].map(a=>slab(a,3,1.95,.34));
    towns=[['Paris',-7.6],['Lyon',7]].map(([name,x])=>{const b=slab([name],2,.95,.2,{size:230});b.mesh.position.set(L+x,1.15,-9);return b});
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
  const brain=pane('brain.jpg',9.2,3.953,PX,2.25,-5.4),queue=pane('queue.jpg',9.4,4.36,PX,2.42,5.6);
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
  let screens=[],frameSpots=[],wide=6,shelf=[],stacked=false;
  function setMedia(list){
    for(const s of screens)root.remove(s.mesh);screens=[];frameSpots=[];
    shelf=list;stacked=portrait;const n=list.length,gap=.7,H=[0,3.1,2.1,1.8][n];
    const sizes=list.map(item=>{if(item.video)return [H*16/9,H];const r=item.media.width/item.media.height,w=n===1?10:n===2?9:8.4;return [w,w/r]});
    // Clips left and right, the message in the widest place.
    const order=list.map((item,i)=>i);if(n===3)order.splice(0,3,0,2,1);
    const total=sizes.reduce((a,b)=>a+b[0],0)+gap*(n-1);let left=-total/2;const places=[];
    for(const i of order){places[i]=left+sizes[i][0]/2;left+=sizes[i][0]+gap}
    wide=stacked?6:total;
    // On a phone they stand one above the other.
    const lift=[];if(stacked){let top=.35;for(let i=n-1;i>=0;i--){const k=5.6/sizes[i][0];sizes[i]=[5.6,sizes[i][1]*k];lift[i]=top+sizes[i][1]/2+.75;top+=sizes[i][1]+1.15}}
    list.forEach((item,i)=>{
      const tex=item.video?new T.VideoTexture(item.media):new T.CanvasTexture(item.media);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=8;
      const [w,h]=sizes[i],mesh=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex}));
      const k=stacked?0:places[i]/(total/2),x=stacked?Q:Q+places[i],z=k*k*1.1,ry=-k*.22,cy=stacked?lift[i]:1.75;mesh.position.set(x,cy,z);mesh.rotation.y=ry;root.add(mesh);
      screens.push({mesh,media:item.media,w,h,item});
      const s=.135,cols=Math.round((w+s)/s),rows=Math.round((h+s)/s);
      for(let layer=0;layer<2;layer++){
        for(let a=0;a<=cols;a++)for(const b of [0,rows])frameSpots.push([x,cy,z,ry,(a/cols-.5)*(w+s),(b/rows-.5)*(h+s),(layer-1)*s]);
        for(let b=1;b<rows;b++)for(const a of [0,cols])frameSpots.push([x,cy,z,ry,(a/cols-.5)*(w+s),(b/rows-.5)*(h+s),(layer-1)*s]);
      }
      const drop=stacked?0:Math.round((cy-h/2-.1)/s);for(const a of [-.3,.3])for(let b=0;b<drop;b++)for(let layer=0;layer<2;layer++)frameSpots.push([x,cy,z,ry,a*w,-h/2-.2-b*s,(layer-1)*s]);
    });
    if(!n){ // Nothing to show yet: he simply stays himself.
    }
    dirty=true;
  }


  // ---------- direction: where he stands, where we stand
  // x, z, yaw | camera | target | fov
  const D=[
    {h:[-5.4,-1.6,-.35],c:[.2,1.25,10.8],l:[.35,2.5,-2],f:38},
    {h:[-6.5,-1.2,.1],c:[-2.2,3.9,10.8],l:[.1,1.6,-2.4],f:40},
    {h:[L+9.7,-5.6,2.75],c:[L+4.6,3.7,11],l:[L+1.5,1.55,-3],f:40},
    {h:[W-6.3,3.2,-.15],c:[W-1.6,3.3,13.8],l:[W-1.2,2.5,-1],f:38},
    {h:[S-4.4,.2,-.15],c:[S-.4,1.0,10.6],l:[S+.6,2.1,0],f:39},
    {h:[S+13.2,0,-.5],c:[S+17.6,.75,6.6],l:[S+15.6,1.75,-.4],f:40},
    {h:[PX-3,-11.2,-1.2],c:[PX-9.4,2.6,-5.4],l:[PX,2.85,-5.4],f:43},
    {h:[PX-2.6,.2,-1.1],c:[PX-8.8,2.4,5.5],l:[PX,2.45,5.5],f:43},
    {h:[K-6.6,2.9,-.1],c:[K-2.4,2.2,12.2],l:[K-1,2.3,0],f:38},
    {h:[O1-2.2,0,-.45],c:[O1+1.3,1.1,9.4],l:[O1,1.95,0],f:38},
    {h:[O2,0,0],c:[O2-2.4,1.9,9.4],l:[O2,2.2,0],f:38},
    {h:[O3-3.2,.6,-.35],c:[O3+.9,1.6,12.4],l:[O3+.1,2.5,0],f:38},
    {h:[Q,0,-.6],c:[Q-.7,1.7,12],l:[Q,2.25,0],f:38},
    {h:[E,0,-1.05],c:[E+.6,1.2,7.4],l:[E,1.4,0],f:38}
  ];
  // While he runs: our place relative to him, and when he moves.
  const R=[null,
    {o:[2,1,8],m:[2,3],w:0},{o:[2.6,1.5,16.2],m:[.02,.34],w:.97,air:[.12,.8,2.9]},{o:[4.4,.6,3.4],m:[0,.27],w:.6,c:.3},
    {o:[-4.6,.42,1.5],m:[0,.8],w:1},{o:[3.6,.5,4.6],m:[0,.82],w:.72},
    {o:[-4.6,.75,.9],m:[0,.82],w:.95},{o:[-5,1.6,2],m:[0,.8],w:.5},{o:[-3.6,.5,2.4],m:[0,.84],w:.95},
    {o:[-4.4,1.15,1.6],m:[.26,.86],w:.9},{o:[-2.4,.38,3.6],m:[0,.86],w:.95},{o:[4.4,3.2,5],m:[0,.85],w:.9},
    {o:[1,1.4,7],m:[0,.6],w:.8},{o:[-3,2.2,6],m:[0,.6],w:.6}];
  const DUR=[0,2.2,2.2,2.3,1.7,1.9,2.2,1.6,1.8,2.3,1.7,1.7,1.9,1.9];
  // Where he is along a leg, with the detours that make him run like a horse.
  function leg(b,k){
    const A=D[b-1],B=D[b],e=k*k*(3-2*k)*.55+k*.45;
    let x=mix(A.h[0],B.h[0],e);let z=mix(A.h[1],B.h[1],e);
    if(b===6)z=mix(A.h[1],B.h[1],phase(k,.66,1));           // straight through the gate
    if(b===8)z=mix(A.h[1],B.h[1],phase(k,.5,1));            // out between the panes
    if(b===9)z=B.h[1]+(A.h[1]-B.h[1])*(1-phase(k,0,.4));
    if(b===10)z+=2.7*phase(k,.1,.4)*(1-phase(k,.82,1));      // into his own outline
    if(b===11)z+=2.6*phase(k,0,.2)*(1-phase(k,.4,.75));
    return [x,z];
  }
  const V3=()=>new T.Vector3(),cp=V3(),cl=V3(),off=V3(),hv=V3();
  let width=1,height=1,portrait=false,tier=1;
  const tiers=[{dpr:1.5,shadow:1024},{dpr:1.25,shadow:1024},{dpr:1,shadow:1024},{dpr:.85,shadow:512},{dpr:.75,shadow:512,lite:true}];
  function resize(w,h){
    width=w;height=h;portrait=w<=h;const q=tiers[tier];
    renderer.setPixelRatio(q.dpr);renderer.setSize(w,h,false);
    camera.aspect=w/h;
    if(sun.shadow.mapSize.x!==q.shadow){sun.shadow.mapSize.set(q.shadow,q.shadow);sun.shadow.map?.dispose();sun.shadow.map=null}
    // The last resort: matte cubes, and only the soft contact shadows.
    sun.castShadow=!q.lite;horse.material=q.lite?matte:glaze;block.material=q.lite?matte:satin;
    if(stacked!==portrait&&shelf.length)setMedia(shelf);
    dirty=true;
  }
  const state={};let flow=0,before=0,tickS=0;
  function render(t,now){
    const last=D.length-1,a=Math.min(last,Math.floor(t)),b=Math.min(last,a+1),u=t-a,A=D[a],B=D[b],r=R[b],sec=now/1000;
    // --- Churro
    const k=u?clamp((u-r.m[0])/(r.m[1]-r.m[0])):0,e=ease(k);
    let x=A.h[0],z=A.h[1],yaw=A.h[2],y=0;
    const moving=b>1&&u>0&&k>0&&k<1;
    if(b>1&&u){
      [x,z]=leg(b,k);
      const p=leg(b,Math.max(0,k-.012)),q=leg(b,Math.min(1,k+.012)),head=Math.atan2(-(q[1]-p[1]),q[0]-p[0]);
      yaw=mix(mix(A.h[2],head,phase(k,0,.1)),B.h[2],phase(k,.84,1));
    }else if(b===1)yaw=mix(A.h[2],B.h[2],e),x=mix(A.h[0],B.h[0],ease(u)),z=mix(A.h[1],B.h[1],ease(u));
    let go=moving?phase(k,0,.1)*(1-phase(k,.88,1)):0,air=0,up=0,alert=0,turn=0,nod=0;
    const span=(p,q)=>Math.sin(Math.PI*clamp((t-p)/(q-p)));
    if(r&&r.air&&u){const q=clamp((k-r.air[0])/(r.air[1]-r.air[0]));air=Math.sin(Math.PI*q);y=air*r.air[2];air=ease(clamp(air*1.7))}
    if(b===5&&u){const q=Math.sin(Math.PI*clamp((k-.08)/.16));y+=.5*q;air=Math.max(air,.6*q)}
    up=Math.max(span(.655,.86),span(12.74,12.96)*.95);
    if(t>8&&t<8.22){const q=(t-8)/.22;air=Math.sin(Math.PI*q);y=air*1.1}
    // He brakes on his haunches.
    if(moving)up=Math.max(up,.34*Math.sin(Math.PI*clamp((k-.86)/.14)));
    const calm=1-clamp(go+up+air);
    const wave=Math.sin(sec*2.1),glance=Math.sin(sec*.55)*.5+Math.sin(sec*.23+1)*.5,shake=(sec%11)>10.3?Math.sin(sec*34)*.5:0;
    turn=calm*((glance>.25?phase(glance,.25,.55)*1.0:0)+shake);nod=calm*(glance<-.45?phase(-glance,.45,.8):0);
    if(t>last-.12)turn=mix(turn,.35,phase(t,last-.12,last));
    if(b===1&&t<.64&&t>.2)alert=1;
    const burst=screens.length?phase(t,11.62,11.97)*(1-phase(t,12.12,12.6)):0;
    const still=t>11.5&&t<12.75&&screens.length;
    if(still){if(t<11.62){}else{x=t<12.02?Q:mix(Q,E,phase(t,12.12,12.8));z=0;yaw=0;go=0;up=0;y=0}}
    sculpt({go,at:Math.hypot(x-A.h[0],z-A.h[1])/3.5+a*.3,up,air,turn:-turn,nod,paw:calm*phase(Math.sin(sec*.8+2),.72,.95)*(.75+.25*Math.sin(sec*9)),alert,wave:still?0:wave});skin();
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

    U.uBlob.value.set(x,z,(1-burst)*.5*Math.exp(-y*1.4));

    // --- the number
    const cell=.125,hit=.665;let shown=0;
    if(t<3){
      const first=t<1,from=first?shapes.sales:shapes.loss,to=first?shapes.loss:shapes.late,n=Math.max(from.length,to.length);shown=n;
      if(first||t===1){
        const fall=clamp((t-.6)/(hit-.6)),sink=clamp((t-.735)/.16);
        const hover=1.55*phase(t,.06,.3)*(1-fall*fall),pit=-2.7*sink*sink,wob=t>hit&&t<.76?Math.sin((t-hit)*160)*(1-(t-hit)/.1)*.06:0,f0=t===1?shapes.sales:from,t0=t===1?shapes.loss:to,n0=Math.max(f0.length,t0.length);shown=n0;
        for(let i=0;i<n0;i++){
          const f=f0[i%f0.length],g=t0[i%t0.length],q=ease(clamp((t-.05)/.2*1.6-hash(i)*.6)),arc=Math.sin(Math.PI*q);
          const X=L+mix(f[0],g[0],q)*cell,Y=mix(f[1],g[1],q)*cell,keep=q<1?(i<f0.length?1:q):i<t0.length?1:0;
          put(block,i,X+arc*(hash(i+9)-.5)*2,Y+hover+pit+wob+arc*hash(i+5)*1.6-(X-L)*.07*sink,-3+arc*(hash(i+2)-.5)*2,cell*.97*keep,arc*3,arc*4,0,cell*3*keep);
          tint(block,i,q>.5?HOT:ORANGE,mix(.9,1.22,hash(i)));
        }
      }else{
        // The unpaid invoices stand on the Lyon side, then slide over the edge.
        const v=t-1,cell=.112,gone=phase(v,0,.17),grow=phase(v,.18,.36),slide=phase(v,.56,.76),over=clamp((v-.66)/.14),X0=mix(L+11.6,L-.1,slide),fall=-2.2*over*over,lean=.2*Math.sin(Math.PI*over)+.06*over;
        const set=v<.18?shapes.loss:shapes.late;shown=set.length;
        for(let i=0;i<shown;i++){
          const g=set[i];
          if(v<.18)put(block,i,L+g[0]*cell,g[1]*cell-2.7-4*gone-g[0]*cell*.07,-3,cell*.97,0,0,0,cell*3);
          else{const d=ease(clamp(grow*1.6-hash(i)*.6)),gx=g[0]*cell,gy=g[1]*cell;put(block,i,X0+gx*Math.cos(lean)-gy*Math.sin(lean),gy*Math.cos(lean)+gx*Math.sin(lean)+fall+(1-d)*3*hash(i+4),-3.2,cell*.97*d,(1-d)*4,(1-d)*3,lean,cell*3*d)}
          tint(block,i,v<.18?HOT:GOLD,mix(.9,1.06,hash(i)));
        }
      }
    }else if(t>8.9&&t<12){
      const wall=shapes.wall,seven=shapes.seven,n=Math.max(wall.length,seven.length),ws=shapes.ws,c7=.15,rise=phase(t,9.1,9.75),out=phase(t,11.25,11.6);shown=n;
      for(let i=0;i<n;i++){
        const f=wall[i%wall.length],g=seven[i%seven.length],q=ease(clamp((t-10.3)/.5*1.5-hash(i)*.5)),arc=Math.sin(Math.PI*q),d=ease(clamp(rise*1.6-hash(i+7)*.6));
        const s=mix(ws*.97*d,c7*.97,q),keep=(q<1?(i<wall.length?1:q):i<seven.length?1:0)*(1-out);
        put(block,i,mix(O2+f[0],O3+1.6+g[0]*c7,q),Math.max(.05,mix(f[1]+(1-d)*2.5,g[1]*c7,q)+arc*(.6+hash(i+5)*2.2)),mix(0,-.4,q)+arc*(hash(i+2)-.5)*3,s*keep,arc*4,arc*3,0,mix(ws*2.2*d,c7*3.4,q)*keep);
        tint(block,i,q>.5?HOT:PEACH,mix(.92,1.06,hash(i)));
      }
    }
    // A soft contact shadow under whatever stands on the floor.
    const rowAt=t<.735?[L,t<.15?3.4:4.9,-2.9,.6*(1-phase(t,.06,.2)+phase(t,.655,.67))]:t>1.3&&t<1.76?[mix(L+11.6,L+.2,phase(t-1,.56,.76)),4.9,-3.1,.6*phase(t,1.3,1.4)*(1-phase(t,1.66,1.74))]:t>9.3&&t<10.6?[O2,2.4,0,.4*phase(t,9.5,9.8)*(1-phase(t,10.3,10.5))]:t>10.6&&t<11.5?[O3+1.6,1.9,-.4,.45*phase(t,10.7,10.9)*(1-phase(t,11.25,11.5))]:[0,0,0,0];
    U.uRow.value.set(...rowAt);
    block.count=shown;block.visible=shown>0;block.instanceMatrix.needsUpdate=block.instanceColor.needsUpdate=true;

    // --- gaps
    const gap=t<3?Math.max(6.1*phase(t,hit,.8),t>hit?.05:0):0;U.uGapA.value.y=gap;
    walls[0].forEach(w=>{w.visible=gap>.001;w.position.x=L+w.side*gap});beds[0].visible=gap>.001;
    towns.forEach((b,i)=>{const on=phase(t,.82,.95)*(1-phase(t,2.6,2.8));b.mesh.visible=on>.01;b.mesh.position.y=mix(-1.1,.75,on)});
    rooster.visible=t>1&&t<3;{const q=phase(t,1.14,1.34),hop=Math.abs(Math.sin(sec*3.2))*.07;rooster.position.set(L+7.1,mix(7,0,q*q)+hop*q,-5.1);rooster.rotation.y=-.12+Math.sin(sec*.8)*.12}

    // --- vans that go out for nothing
    const atShop=t>1.9&&t<4,atTap=t>7.06&&t<9.2;vans.visible=shop.visible=atShop||atTap;bird.visible=atShop;
    tick.visible=atTap||t>2.3;
    if(atShop){
      shop.position.set(W+4.6,0,-2.2);
      const v=clamp((t-2.16)/.82);
      for(let i=0;i<VANS;i++){
        const s0=i<2?i*.2:.4+(i-2)*.0088,len=i<2?.34:.2,q=(v-s0)/len,col=i%8,row=Math.floor(i/8),sx=W+.6-col*1.95,sz=-9.2+row*1.75;
        if(q<=0){van(i,0,-40,0,0,0);continue}
        const far=W-16,turnX=W+3.4,r=.85,lane=1.9;let x,z,yw;
        if(q<.4){x=mix(far,turnX,ease(q/.4)*.3+q/.4*.7);z=lane;yw=0}
        else if(q<.62){const h=clamp((q-.4)/.22)*Math.PI;x=turnX+Math.sin(h)*r;z=lane-r+Math.cos(h)*r;yw=h}
        else{const h=ease(clamp((q-.62)/.38));x=mix(turnX,sx,h);z=mix(lane-2*r,sz,h);yw=Math.PI+Math.sin(h*Math.PI)*-.5}
        van(i,x,Math.abs(Math.sin(x*3))*.015,z,yw);
      }
      const f=phase(t,2.1,2.5);bird.position.set(W-.6+mix(-9,0,f)+Math.sin(sec*.9)*.5,mix(5,1.75,f)+Math.sin(sec*2.2)*.13,mix(4,.2,f));bird.rotation.set(0,Math.sin(sec*.9)*.2,Math.sin(sec*4)*.06);
    }else if(atTap){
      shop.position.set(K+6.4,0,-2.6);
      const halt=phase(t,8.02,8.1),spin=phase(t,8.1,8.24),home=clamp((t-8.24)/.4);flow+=Math.min(.05,Math.max(0,sec-before))*1.5*(1-halt);
      for(let i=0;i<VANS;i++){const row=i%4,col=Math.floor(i/4),len=12*2.3,x=((col*2.3+row*.8+flow)%len)-len/2-5;
        const edge=clamp((x+len/2+5)/1.5)*clamp((len/2-5.1-x)/1.2);
        van(i,K+x-home*home*34,0,1.2-row*1.75+Math.sin(spin*Math.PI)*.3,spin*Math.PI,Math.max(.001,home>0||halt>0?(edge>.02?1:.001):edge))}
    }
    before=sec;vans.instanceMatrix.needsUpdate=vans.visible;

    // --- signs, slabs
    const ss=t>3&&t<6.6;
    signs.forEach((s,i)=>{
      const sx=S+(i-.05)*3.45-1.2,breakAt=4+[.2,.3,.4][i]*1.02,tau=(t-breakAt)*DUR[5];s.show=ss;
      s.mesh.position.set(sx,1.72,0);s.mesh.rotation.z=Math.sin(sec*1.2+i)*.008;smash(s,i*126,ss?tau:0,sx,1.72,0,[7.5,5.5,2.6]);
      for(const l of s.legs){l.visible=ss&&tau<=0;l.position.set(sx+l.off*.95,.4,0);l.scale.y=.8}
    });
    shards.visible=t>4&&t<6;shards.instanceMatrix.needsUpdate=shards.instanceColor.needsUpdate=shards.visible;

    // --- daylight
    const dawn=clamp((t-8.03)/.47),day=phase(t,8.2,8.48);
    U.uOrigin.value.set(K-2,6.5);U.uWave.value=dawn?dawn**3.2*330+dawn*12:0;U.uSky.value=phase(t,8.3,8.6);
    if(t>=8.9)U.uWave.value=1e4;
    sun.intensity=mix(3.5,4.1,day);rim.intensity=mix(2.8,.3,day);hemi.intensity=mix(.4,1,day);scene.environmentIntensity=mix(.62,.6,day);

    // --- gate and product
    const gs=t>4.6&&t<5.86;gate.visible=gs;const open=phase(t,5.3,5.52);leafs[0].rotation.y=open*1.75;leafs[1].rotation.y=-open*1.75;
    brain.visible=t>5&&t<7;queue.visible=t>6.02&&t<8;
    // --- coin
    coin.visible=t>8.44&&t<10.5;const c=clamp((t-8.46)/.3),land=clamp((t-8.67)/.14);
    const cy=c<.72?1.35+7*(1-(c/.72)**2):1.35+.55*Math.abs(Math.sin((c-.72)/.28*Math.PI))*(1-c)*3;
    coin.position.set(O1+1.5,cy,0);coin.rotation.y=(1-ease(c))*18-.28+(c===1?Math.sin(sec*.9)*.16:0);coin.rotation.z=Math.sin(land*14)*(1-land)*.12;
    U.uTrail.value.set(O1-2.1,t>8.95&&t<11.6?(t>=11?O3+60*phase(t,11,11.5):x):0);

    // --- screens
    screens.forEach((s,i)=>{const on=phase(t,11.86,11.99)*(1-phase(t,12.06,12.2));s.mesh.visible=on>.01;if(on>.01&&s.item.video&&s.media.readyState>=2&&s.media.paused)s.mesh.material.map.needsUpdate=true;s.mesh.scale.set(1,Math.max(.001,on),1)});

    // --- camera: one shot
    const cu=u?clamp(u/(r.c||1)):0,w=u?Math.sin(Math.PI*cu)**1.15*r.w:0,s=ease(cu);
    cp.set(mix(A.c[0],B.c[0],s),mix(A.c[1],B.c[1],s),mix(A.c[2],B.c[2],s));cl.set(mix(A.l[0],B.l[0],s),mix(A.l[1],B.l[1],s),mix(A.l[2],B.l[2],s));
    hv.set(x,y*.55,z);
    if(w){const g=ease(clamp(w*1.12));off.set(...r.o).add(hv);cp.lerp(off,g);off.copy(hv);off.y+=1.1;off.x+=b===9?2.4:.8;cl.lerp(off,g)}
    const hold=(1-Math.sin(Math.PI*clamp(u)))*(t>5.5&&t<7.5?.2:1);
    cp.x+=Math.sin(sec*.21)*.35*hold;cp.y+=Math.sin(sec*.29+1)*.13*hold;
    for(const [at,amp] of [[hit,.17],[1.8,.1],[8.03,.06],[8.67,.07]]){const q=(t-at)*DUR[Math.ceil(at)];if(q>0&&q<.5){const f=(1-q/.5)**2*amp;cp.y+=Math.sin(q*75)*f;cp.x+=Math.sin(q*61+1)*f*.6}}
    let fov=mix(A.f,B.f,s)+7*w;
    if(b===12||a===12){const need=1.1+(wide+1.5)/(2*Math.tan(A.f/2*Math.PI/180)*camera.aspect);D[12].c[2]=portrait?9.5:Math.max(9.6,need);D[12].l[1]=portrait?3:2.25}
    if(portrait){fov=mix(fov,64,.9);const pull=mix(2.1,1.05,w);cp.sub(cl).multiplyScalar(pull).add(cl);cp.y=Math.max(.35,cp.y)}
    cp.y=Math.max(.3,cp.y);camera.fov=fov;camera.position.copy(cp);camera.lookAt(cl);camera.updateProjectionMatrix();camera.updateMatrixWorld();
    const fx=mix(x,cl.x,.6);sun.target.position.set(fx,0,0);sun.position.set(fx-4.5,11,7.5);rim.target.position.set(fx,1,0);rim.position.set(fx+5,4,-8);
    sky.position.copy(cp);
    renderer.shadowMap.needsUpdate=u>0||++tickS%3===0||dirty;dirty=false;renderer.render(scene,camera);
    state.day=day;state.burst=burst;
    return state;
  }
  // Give up resolution before smoothness, and take it back when the machine
  // has room again. Upgrades wait for a still moment.
  let slow=0,smooth=0,lastAt=0,barred=0;
  function pace(now,moving){
    const d=now-lastAt;lastAt=now;if(d<=0||d>250)return;
    slow=slow*.96+(d>20.5?.04:0);smooth=d<18.5?smooth+1:Math.max(0,smooth-12);
    if(slow>(tier===tiers.length-2?.75:.55)&&tier<tiers.length-1){barred=now+25000;tier++;slow=smooth=0;resize(width,height)}
    else if(smooth>170&&!moving&&tier&&now>barred){tier--;smooth=0;resize(width,height)}
  }
  function label(i){const s=screens[i];off.set(s.mesh.position.x,stacked?s.mesh.position.y-s.h/2-.2:-.12,s.mesh.position.z+.5).project(camera);return [(off.x+1)/2*width,(1-off.y)/2*height]}
  const ray=new T.Raycaster();
  function pick(px,py){ray.setFromCamera(new T.Vector2(px/width*2-1,1-py/height*2),camera);const h=ray.intersectObjects(screens.map(s=>s.mesh).filter(m=>m.visible))[0];return h?screens.find(s=>s.mesh===h.object).item:null}
  makeShapes();makeSlabs();makeCoin();
  return {render,resize,pace,setMedia,label,pick,get tier(){return tier},set tier(v){tier=v;resize(width,height)},get count(){return hn},info:renderer.info,D,R};
};
