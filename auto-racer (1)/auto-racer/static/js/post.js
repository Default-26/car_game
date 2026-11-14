import * as THREE from 'three';

/* Renders the 3D scene into a (low-res) target, then composites it with:
   ink outlines from depth, radial speed blur + streaks, colour grading, dither + posterise, vignette. */
export class PostFX {
  constructor(renderer) {
    this.r = renderer; this.rt = null; this.style = 'ps2';
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: {
        tColor: { value: null }, tDepth: { value: null },
        texel: { value: new THREE.Vector2(1 / 640, 1 / 448) }, rtSize: { value: new THREE.Vector2(640, 448) },
        aspect: { value: 16 / 9 }, near: { value: 0.3 }, far: { value: 2500 },
        speed: { value: 0 }, time: { value: 0 }, flash: { value: 0 },
        tint: { value: new THREE.Vector3(1, 1, 1) }, shadow: { value: new THREE.Vector3(1, 1, 1) },
        sat: { value: 1.3 }, contrast: { value: 1.1 }, bright: { value: 1 },
        levels: { value: 18 }, edgeAmt: { value: 1 }, scan: { value: 0.05 }, lens: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: /* glsl */`
        varying vec2 vUv;
        uniform sampler2D tColor, tDepth; uniform vec2 texel, rtSize;
        uniform float aspect, near, far, speed, time, flash, sat, contrast, bright, levels, edgeAmt, scan, lens;
        uniform vec3 tint, shadow;
        float lin(float d){ float z=d*2.-1.; return (2.*near*far)/(far+near-z*(far-near)); }
        float hash(float n){ return fract(sin(n*91.3458)*47453.5453); }
        float bayer(vec2 p){ // 4x4 ordered dither in [-0.5,0.5]
          vec2 q=mod(floor(p),4.);
          float v=0.;
          if(q.x<2.&&q.y<2.) v=(q.x==0.&&q.y==0.)?0.:(q.x==1.&&q.y==0.)?8.:(q.x==0.&&q.y==1.)?12.:4.;
          else if(q.x>=2.&&q.y<2.) v=(q.x==2.&&q.y==0.)?2.:(q.x==3.&&q.y==0.)?10.:(q.x==2.&&q.y==1.)?14.:6.;
          else if(q.x<2.&&q.y>=2.) v=(q.x==0.&&q.y==2.)?3.:(q.x==1.&&q.y==2.)?11.:(q.x==0.&&q.y==3.)?15.:7.;
          else v=(q.x==2.&&q.y==2.)?1.:(q.x==3.&&q.y==2.)?9.:(q.x==2.&&q.y==3.)?13.:5.;
          return v/16.-0.47;
        }
        void main(){
          vec2 uv=vUv; vec2 p=uv-0.5; p.x*=aspect; float r=length(p);
          // ---- radial speed blur (stronger at the edges) ----
          float k=speed*0.05*smoothstep(0.12,0.8,r);
          vec2 dir=(uv-0.5)*k;
          vec3 c=vec3(0.);
          for(int i=0;i<7;i++){ c+=texture2D(tColor, uv-dir*float(i)/6.).rgb; }
          c/=7.;
          // ---- ink outlines (laplacian on linear depth, ignores slanted planes) ----
          float dc=lin(texture2D(tDepth,uv).r);
          float dl=lin(texture2D(tDepth,uv-vec2(texel.x,0.)).r), dr=lin(texture2D(tDepth,uv+vec2(texel.x,0.)).r);
          float du=lin(texture2D(tDepth,uv+vec2(0.,texel.y)).r), dd=lin(texture2D(tDepth,uv-vec2(0.,texel.y)).r);
          float lap=abs(dl+dr-2.*dc)+abs(du+dd-2.*dc);
          float edge=smoothstep(0.045,0.09,lap/max(dc,0.5));
          edge*=1.-smoothstep(160.,420.,dc);
          edge*=edgeAmt*(1.-speed*0.35*smoothstep(0.2,0.7,r));
          // ---- to display space + grade ----
          c=pow(max(c,0.),vec3(1./2.2));
          float lum=dot(c,vec3(.299,.587,.114));
          c*=mix(shadow,vec3(1.),smoothstep(0.04,0.55,lum));
          c*=tint;
          lum=dot(c,vec3(.299,.587,.114));
          c=mix(vec3(lum),c,sat);
          c=(c-0.5)*contrast+0.5; c*=bright;
          c=mix(c,vec3(0.02,0.02,0.07),edge);
          // ---- speed streaks ----
          float a=atan(p.y,p.x);
          float id=floor(a*70.+floor(time*14.)*13.);
          float st=step(0.9,hash(id))*smoothstep(0.3,0.78,r)*smoothstep(0.35,0.95,speed);
          float st2=step(0.97,hash(id+7.))*smoothstep(0.2,0.7,r)*smoothstep(0.55,1.0,speed);
          c=mix(c,vec3(1.),clamp(st*0.45+st2*0.55,0.,0.75));
          // ---- dither + posterise ----
          vec2 px=uv*rtSize;
          c+=bayer(px)/levels*1.2;
          c=floor(c*levels+0.5)/levels;
          // ---- vignette / scan / flash ----
          c*=1.-smoothstep(0.5,1.05,r)*(0.28+0.2*speed);
          c*=1.-scan*step(1.,mod(gl_FragCoord.y,2.));
          c=mix(c,vec3(1.,.95,.8),flash*0.7);
          gl_FragColor=vec4(clamp(c,0.,1.),1.);
        }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(quad);
  }

  setStyle(style) { this.style = style; this.resize(); }

  resize() {
    const size = this.r.getDrawingBufferSize(new THREE.Vector2());
    let H = this.style === 'ps2' ? 448 : Math.min(size.y, 1080);
    H = Math.max(240, Math.min(H, size.y));
    const W = Math.round(H * size.x / size.y);
    if (this.rt) { this.rt.dispose(); this.rt.depthTexture && this.rt.depthTexture.dispose(); }
    const depth = new THREE.DepthTexture(W, H);
    depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(W, H, {
      type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      depthBuffer: true, depthTexture: depth, generateMipmaps: false,
    });
    const u = this.mat.uniforms;
    u.tColor.value = this.rt.texture; u.tDepth.value = depth;
    u.texel.value.set(1 / W, 1 / H); u.rtSize.value.set(W, H); u.aspect.value = W / H;
    u.levels.value = this.style === 'ps2' ? 20 : 64;
    u.scan.value = this.style === 'ps2' ? 0.05 : 0;
  }

  /* o: {speed, time, flash, grade:{tint,shadow,sat,contrast,bright}, edge} */
  render(scene, camera, o = {}) {
    if (!this.rt) this.resize();
    const u = this.mat.uniforms;
    u.near.value = camera.near; u.far.value = camera.far;
    u.speed.value = o.speed || 0; u.time.value = o.time || 0; u.flash.value = o.flash || 0;
    u.edgeAmt.value = o.edge == null ? 1 : o.edge;
    const g = o.grade;
    if (g) { u.tint.value.set(...g.tint); u.shadow.value.set(...g.shadow); u.sat.value = g.sat; u.contrast.value = g.contrast; u.bright.value = g.bright; }
    this.r.setRenderTarget(this.rt);
    this.r.clear();
    this.r.render(scene, camera);
    this.r.setRenderTarget(null);
    this.r.render(this.scene, this.cam);
  }
}
