import * as THREE from '../vendor/three.min.js';

// Renders the world at low resolution, then passes it through a fake analog video link.
export class Video {
  constructor(canvas) {
    THREE.ColorManagement.enabled = false;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setPixelRatio(1);
    this.camera = new THREE.PerspectiveCamera(100, 1, 0.05, 1000);
    this.target = new THREE.WebGLRenderTarget(320, 240, { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
    this.uniforms = {
      tex: { value: this.target.texture }, time: { value: 0 }, res: { value: new THREE.Vector2() },
      noise: { value: 0.5 }, interference: { value: 0 }, lost: { value: 0 }, flash: { value: 0 },
    };
    this.scene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.uniforms, depthTest: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.0,1.0); }',
      fragmentShader: `
        precision highp float;
        varying vec2 vUv;
        uniform sampler2D tex; uniform vec2 res;
        uniform float time, noise, interference, lost, flash;
        float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
        void main(){
          vec2 c = vUv - 0.5;
          vec2 uv = 0.5 + c * (1.0 + 0.09 * dot(c,c)) * 0.975;   // lens bulge
          float line = floor(uv.y * res.y);
          float t = floor(time * 30.0);
          float bad = interference * noise * 2.0;
          float tear = step(0.985 - bad * 0.25, rnd(vec2(floor(line / 4.0), t)));
          uv.x += (rnd(vec2(line, t)) - 0.5) * (0.002 * noise + 0.01 * bad) + tear * (rnd(vec2(t, line)) - 0.5) * 0.12 * (noise * 0.4 + bad);
          float shift = (1.0 + 3.0 * bad) / res.x * noise * 1.6;
          vec3 col = vec3(texture2D(tex, uv + vec2(shift, 0.0)).r, texture2D(tex, uv).g, texture2D(tex, uv - vec2(shift, 0.0)).b);
          col = floor(col * 24.0 + rnd(floor(uv * res)) ) / 24.0;  // dithered colour depth
          vec2 px = floor(uv * res);
          float snow = rnd(px + t * 1.37);
          col += (snow - 0.5) * (0.16 * noise + 0.3 * bad);
          col = mix(col, vec3(snow), clamp(bad * 0.3, 0.0, 0.7));
          col *= 1.0 - 0.18 * noise * step(0.5, fract(uv.y * res.y * 0.5));
          col += 0.05 * noise * smoothstep(0.06, 0.0, abs(fract(uv.y - time * 0.17) - 0.5));
          col *= 1.0 - dot(c,c) * 0.7;
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) col = vec3(0.0);
          float s = rnd(floor(vUv * res) + t * 7.1) * (0.75 + 0.25 * sin(vUv.y * 30.0 + time * 22.0));
          col = mix(col, vec3(s), lost);
          col = mix(col, vec3(1.0), flash);
          gl_FragColor = vec4(col, 1.0);
        }`,
    })));
  }

  resize(w, h, fov = 90) {
    this.renderer.setSize(w, h, false);
    const low = 270;
    const lw = Math.round(low * w / h);
    this.target.setSize(lw, low);
    this.uniforms.res.value.set(lw, low);
    this.camera.aspect = w / h;
    // keep a wide view in portrait without fish-eyeing landscape
    this.camera.fov = w > h ? fov : fov + 15;
    this.camera.updateProjectionMatrix();
  }

  render(scene, time) {
    this.uniforms.time.value = time % 100;
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.quadCam);
  }
}
