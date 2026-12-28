import * as THREE from '../vendor/three.min.js';

// Vertices snap to a coarse screen grid, like a PS1.
function ps1(mat) {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <project_vertex>',
      `#include <project_vertex>
       if (gl_Position.w > 0.0) {
         vec2 grid = vec2(200.0, 130.0);
         gl_Position.xy = floor(gl_Position.xy / gl_Position.w * grid + 0.5) / grid * gl_Position.w;
       }`);
  };
  return mat;
}
const lambert = (color, extra = {}) => ps1(new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra }));
const basic = (opts) => ps1(new THREE.MeshBasicMaterial(opts));

function pixelTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}

// Deterministic random so the dreamscape is the same every flight.
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export function buildWorld() {
  const scene = new THREE.Scene();
  const colliders = [];
  const floaters = [];
  scene.fog = new THREE.Fog(0xd9708f, 60, 320);

  scene.add(new THREE.HemisphereLight(0xc9b6ff, 0x5a2a4a, 2.2));
  const sun = new THREE.DirectionalLight(0xffc08a, 1.8);
  sun.position.set(-0.4, 0.35, -1);
  scene.add(sun);

  // sky: gradient dome, a huge sun and a few stars. Follows the camera.
  const sky = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 p; void main(){
      float h = normalize(p).y;
      vec3 c = mix(vec3(0.85,0.44,0.56), vec3(0.36,0.20,0.55), smoothstep(0.0,0.3,h));
      c = mix(c, vec3(0.05,0.03,0.18), smoothstep(0.3,0.9,h));
      gl_FragColor = vec4(c,1.0); }`,
  }));
  dome.renderOrder = -2;
  sky.add(dome);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(60, 20), new THREE.MeshBasicMaterial({ color: 0xffd9a0, fog: false, depthWrite: false }));
  disc.position.set(-150, 80, -420);
  disc.lookAt(0, 0, 0);
  disc.renderOrder = -1;
  sky.add(disc);
  const stars = [];
  for (let i = 0; i < 300; i++) {
    const v = new THREE.Vector3(rand() - 0.5, rand() * 0.5 + 0.12, rand() - 0.5).normalize().multiplyScalar(470);
    stars.push(v.x, v.y, v.z);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(stars, 3));
  sky.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.5, sizeAttenuation: false, fog: false })));
  scene.add(sky);

  // checkerboard ground, subdivided so vertex snapping does not tear it apart
  const checker = pixelTexture(32, 32, (g) => {
    for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) {
      g.fillStyle = (x + y) % 2 ? '#7a3f78' : '#4a2a63';
      g.fillRect(x * 16, y * 16, 16, 16);
    }
    for (let i = 0; i < 90; i++) { g.fillStyle = '#ffffff14'; g.fillRect((rand() * 32) | 0, (rand() * 32) | 0, 1, 1); }
  }, 80);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200, 100, 100), lambert(0xffffff, { map: checker }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  function box(x, y, z, w, h, d, color, solid = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert(color));
    m.position.set(x, y, z);
    scene.add(m);
    if (solid) colliders.push(new THREE.Box3().setFromCenterAndSize(m.position, new THREE.Vector3(w, h, d)));
    return m;
  }
  function doorway(x, z, w, h, color) {
    box(x - w / 2 - 0.6, h / 2, z, 1.2, h, 1.2, color);
    box(x + w / 2 + 0.6, h / 2, z, 1.2, h, 1.2, color);
    box(x, h + 0.6, z, w + 2.4, 1.2, 1.2, color);
  }
  function island(x, y, z, r, color = 0x6fbfa0) {
    box(x, y - 0.5, z, r * 2, 1, r * 2, color);
    const rock = new THREE.Mesh(new THREE.ConeGeometry(r * 1.3, r * 1.8, 4), lambert(0x6b3b5c));
    rock.position.set(x, y - 1 - r * 0.9, z);
    rock.rotation.set(Math.PI, Math.PI / 4, 0);
    scene.add(rock);
    colliders.push(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x, y - 1 - r * 0.45, z), new THREE.Vector3(r * 1.2, r * 0.9, r * 1.2)));
  }

  // launch pad
  box(0, 0.25, 0, 4, 0.5, 4, 0xe8d8c0);

  // a path of impossible doors leading away from the pad
  doorway(0, -25, 6, 7, 0xf2e6d0);
  doorway(-6, -55, 5, 9, 0xd8486b);
  doorway(5, -85, 4, 6, 0x3fc5c0);

  // staircase to nowhere
  for (let i = 0; i < 18; i++) box(-24 + i * 0.2, 0.5 + i * 0.9, -45 - i * 1.6, 7, 0.5, 1.6, i % 2 ? 0xf2e6d0 : 0xc9a8d8);

  // giant chair
  const cx = 28, cz = -60;
  for (const [dx, dz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) box(cx + dx, 5, cz + dz, 1, 10, 1, 0x8a3b30);
  box(cx, 10.5, cz, 10, 1, 10, 0xa84a38);
  box(cx, 17, cz - 4.5, 10, 12, 1, 0xa84a38);

  // monoliths
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1;
    const h = 6 + rand() * 30;
    box(side * (38 + rand() * 60), h / 2, 10 - rand() * 210, 2 + rand() * 4, h, 2 + rand() * 4, [0x2b1b4a, 0x503070, 0x2f6f7a][i % 3]);
  }

  // distant pyramids
  for (const [x, z, s] of [[-140, -230, 60], [110, -260, 80]]) {
    const p = new THREE.Mesh(new THREE.ConeGeometry(s, s, 4), lambert(0xc96a5a));
    p.position.set(x, s / 2, z);
    scene.add(p);
  }

  // islands on the way to the television
  island(-14, 9, -90, 4);
  island(18, 17, -115, 5);
  island(0, 11, -150, 7);

  // floating junk (decoration only)
  for (let i = 0; i < 40; i++) {
    const g = [new THREE.BoxGeometry(1, 1, 1), new THREE.OctahedronGeometry(0.9), new THREE.TetrahedronGeometry(1)][i % 3];
    const m = new THREE.Mesh(g, lambert([0xff77aa, 0x66ddee, 0xffd27f, 0xf2e6d0][i % 4]));
    const x = (rand() < 0.5 ? -1 : 1) * (10 + rand() * 45);
    m.position.set(x, 8 + rand() * 40, -rand() * 180);
    m.scale.setScalar(0.6 + rand() * 1.8);
    scene.add(m);
    floaters.push({ m, y: m.position.y, phase: rand() * 7, speed: 0.2 + rand() * 0.6 });
  }

  // the old television
  const tv = new THREE.Group();
  tv.position.set(0, 12.9, -150);
  const part = (w, h, d, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    tv.add(m);
    return m;
  };
  const wood = lambert(0x8b5a2b), dark = lambert(0x1a1414), metal = lambert(0xcfd3da);
  part(3.6, 2.7, 1.8, 0, 0, 0, wood);
  part(2.6, 2.2, 0.1, -0.4, 0, 0.92, dark);
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 48; screenCanvas.height = 36;
  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.magFilter = screenTex.minFilter = THREE.NearestFilter;
  screenTex.generateMipmaps = false;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.9), basic({ map: screenTex, fog: false }));
  screen.position.set(-0.4, 0, 0.99);
  tv.add(screen);
  part(0.35, 0.35, 0.2, 1.35, 0.6, 0.95, metal);
  part(0.35, 0.35, 0.2, 1.35, 0.05, 0.95, metal);
  for (let i = 0; i < 3; i++) part(0.55, 0.08, 0.1, 1.35, -0.55 - i * 0.2, 0.93, dark);
  for (const s of [-1, 1]) {
    const a = part(0.08, 2, 0.08, s * 0.6, 2.2, 0, metal);
    a.rotation.z = -s * 0.5;
    part(0.3, 0.5, 0.3, s * 1.4, -1.55, 0, dark);
  }
  scene.add(tv);
  const tvBox = new THREE.Box3().setFromCenterAndSize(tv.position, new THREE.Vector3(3.6, 2.7, 2));

  // faint beam so the set can be found
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.2, 120, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x9ff6ff, transparent: true, opacity: 0.16, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  beam.position.set(0, 75, -150);
  scene.add(beam);

  const sctx = screenCanvas.getContext('2d');
  const img = sctx.createImageData(48, 36);
  let lastStatic = 0;

  function update(t, camPos) {
    sky.position.copy(camPos);
    for (const f of floaters) {
      f.m.position.y = f.y + Math.sin(t * f.speed + f.phase) * 1.5;
      f.m.rotation.x = t * f.speed * 0.5;
      f.m.rotation.y = t * f.speed * 0.7;
    }
    if (t - lastStatic > 0.06) {
      lastStatic = t;
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() * 255;
        img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = Math.min(255, v + 30); img.data[i + 3] = 255;
      }
      sctx.putImageData(img, 0, 0);
      screenTex.needsUpdate = true;
    }
  }

  return { scene, colliders, tvBox, tvPos: tv.position, update };
}
