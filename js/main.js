import * as THREE from '../vendor/three.min.js';
import { buildWorld } from './world.js';
import { Drone } from './drone.js';
import { Input } from './input.js';
import { Video } from './video.js';
import { Sound } from './audio.js';

const $ = (id) => document.getElementById(id);
const world = buildWorld();
const video = new Video($('game'));
const drone = new Drone();
const sound = new Sound();
const input = new Input(action);

// ---- settings ----
const settings = { drone: 'quad', mode: 'angle', gyro: 'off', throttle: 'hover', tilt: 20, fov: 90, rate: 400, weight: 'medium', noise: 50, sound: 'on' };
try {
  const saved = JSON.parse(localStorage.getItem('warkot') || '{}');
  if (!saved.weight) delete saved.rate; // saved before the heavier handling: take the new default
  Object.assign(settings, saved);
} catch { /* storage unavailable */ }

function save() {
  try { localStorage.setItem('warkot', JSON.stringify(settings)); } catch { /* storage unavailable */ }
}
function syncSettings() {
  for (const key of Object.keys(settings)) if ($('s-' + key)) $('s-' + key).value = settings[key];
  $('b-dive').classList.toggle('hidden', settings.drone === 'dart');
  document.querySelector('[data-act=mode]').classList.toggle('hidden', settings.drone === 'dart');
  $('v-tilt').value = settings.tilt + '°';
  $('v-fov').value = settings.fov + '°';
  $('v-rate').value = settings.rate + '°/s';
  $('v-noise').value = settings.noise + '%';
  $('b-recenter').classList.toggle('hidden', settings.gyro === 'off');
  sound.enabled = settings.sound === 'on';
}
for (const key of Object.keys(settings)) {
  $('s-' + key)?.addEventListener('input', (ev) => {
    const value = ev.target.value;
    settings[key] = typeof settings[key] === 'number' ? Number(value) : value;
    syncSettings();
    resize();
    save();
  });
}
syncSettings();

// ---- game state ----
let state = 'menu'; // menu | flying | crashed | struck | result
let camTilt = 0, flightTime = 0, stateTime = 0, message = '', messageTime = 0;

function show() {
  $('menu').classList.toggle('hidden', state !== 'menu');
  $('result').classList.toggle('hidden', state !== 'result');
  $('osd').classList.toggle('hidden', state === 'menu' || state === 'result');
  $('touch').classList.toggle('hidden', !(state === 'flying' || state === 'crashed') || !matchMedia('(pointer: coarse)').matches);
}
function setState(s) { state = s; stateTime = 0; show(); }
function say(text, seconds = 2) { message = text; messageTime = seconds; }

function armHint() {
  const how = input.source === 'pad' ? 'PRESS R1' : input.source === 'touch' ? 'TAP ARM' : 'PRESS SPACE';
  return `${how} TO ARM`;
}

function restart() {
  drone.reset();
  input.resetThrottle();
  input.recenter();
  camTilt = settings.drone === 'dart' ? 0 : settings.tilt;
  flightTime = 0;
  message = '';
  setState('flying');
}

async function fly() {
  sound.start();
  document.activeElement?.blur();
  if (settings.gyro !== 'off' && !(await input.enableGyro())) say('GYRO NOT ALLOWED', 4);
  if (matchMedia('(pointer: coarse)').matches) {
    try {
      await document.documentElement.requestFullscreen?.();
      await screen.orientation?.lock?.('landscape');
    } catch { /* not supported everywhere */ }
  }
  restart();
}

function action(name) {
  if (name === 'confirm') {
    if (state === 'menu') fly();
    else if (state === 'result') restart();
    return;
  }
  if (name === 'menu') {
    if (state === 'menu') fly(); else setState('menu');
    return;
  }
  if (state === 'result' && name === 'reset') return restart();
  if (state !== 'flying' && !(state === 'crashed' && name === 'reset')) return;
  if (name === 'arm') {
    sound.start();
    drone.arm(!drone.armed);
    if (drone.armed) say('ARMED - MOVE THROTTLE', 2.5);
  } else if (name === 'mode') {
    if (settings.drone === 'dart') return;
    settings.mode = settings.mode === 'angle' ? 'acro' : 'angle';
    syncSettings();
    save();
  } else if (name === 'reset') restart();
  else if (name === 'recenter') { input.recenter(); say('GYRO CENTERED', 1); }
}

$('start').addEventListener('click', fly);
$('again').addEventListener('click', restart);
$('tomenu').addEventListener('click', () => setState('menu'));

const padStatus = () => {
  input.pollPad();
  $('pad-status').textContent = input.pad ? `Controller connected: ${input.pad.id.split('(')[0].trim()}` : 'Controller: press any button to connect';
};

function resize() { video.resize(innerWidth, innerHeight, settings.fov); }
addEventListener('resize', resize);
screen.orientation?.addEventListener?.('change', () => setTimeout(() => input.recenter(), 400));
resize();

const fmt = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const camOffset = new THREE.Quaternion(), look = new THREE.Euler();
const X = new THREE.Vector3(1, 0, 0);

function tick(dt, now) {
  padStatus();
  stateTime += dt;
  messageTime -= dt;
  const controls = input.read(dt, settings.gyro);
  const u = video.uniforms;
  u.noise.value = settings.noise / 100;
  u.flash.value = 0;
  u.lost.value = 0;

  if (state === 'flying') {
    if (drone.armed) flightTime += dt;
    const hit = drone.update(dt, controls, settings, world);
    if (hit === 'tv') {
      sound.strike();
      navigator.vibrate?.(400);
      input.pad?.vibrationActuator?.playEffect('dual-rumble', { duration: 600, strongMagnitude: 1, weakMagnitude: 1 }).catch(() => {});
      drone.armed = false;
      setState('struck');
    } else if (hit === 'crash') {
      sound.crash();
      navigator.vibrate?.(150);
      drone.armed = false;
      setState('crashed');
    }
  } else if (state === 'struck') {
    u.flash.value = Math.max(0, 1 - stateTime / 0.25);
    u.lost.value = 1;
    if (stateTime > 2.2) { $('r-time').textContent = fmt(flightTime); setState('result'); }
  } else if (state === 'crashed') {
    u.lost.value = Math.min(0.85, stateTime * 3);
    if (stateTime > 1.8) restart();
  } else if (state === 'result') u.lost.value = 0.8;

  sound.motor(state === 'flying' && drone.armed, drone.motor);

  // camera
  const cam = video.camera;
  if (state === 'menu') {
    const a = now * 0.15;
    cam.position.set(Math.sin(a) * 11, 15, world.tvPos.z + 6 + Math.cos(a) * 5);
    cam.lookAt(world.tvPos);
    u.interference.value = 0.05;
  } else {
    cam.position.copy(drone.pos);
    // the Dart and a dive look exactly where they are going
    const wanted = settings.drone === 'dart' || drone.diving ? 0 : settings.tilt;
    camTilt += (wanted - camTilt) * (1 - Math.exp(-8 * dt));
    cam.quaternion.copy(drone.quat)
      .multiply(camOffset.setFromEuler(look.set(controls.lookPitch, controls.lookYaw, 0, 'YXZ')))
      .multiply(camOffset.setFromAxisAngle(X, THREE.MathUtils.degToRad(camTilt)));
    // signal gets rough near the ground far from the pad, and at altitude
    const far = Math.max(0, drone.pos.length() - 90) / 250;
    u.interference.value = Math.min(1, far * (drone.pos.y < 3 ? 2 : 1));
  }
  world.update(now, cam.position);
  video.render(world.scene, now);

  $('o-mode').textContent = settings.drone === 'dart' ? 'DART' : drone.diving ? 'DIVE' : settings.mode.toUpperCase();
  $('o-arm').textContent = drone.armed ? 'ARMED' : 'DISARMED';
  $('o-time').textContent = fmt(flightTime);
  $('o-lq').textContent = state === 'flying' ? Math.round(99 - u.interference.value * 70) : 0;
  $('o-thr').textContent = Math.round(drone.throttle * 100);
  $('o-spd').textContent = Math.round(drone.vel.length() * 3.6);
  $('o-alt').textContent = Math.max(0, drone.pos.y - 0.25).toFixed(0);
  $('o-msg').textContent =
    state === 'crashed' ? 'CRASHED' : state === 'struck' ? 'SIGNAL LOST' :
    messageTime > 0 ? message : drone.armed ? '' : armHint();
}

let last = performance.now();
function frame(ms) {
  const dt = Math.min(0.05, Math.max(0, (ms - last) / 1000));
  last = ms;
  tick(dt, ms / 1000);
  requestAnimationFrame(frame);
}
show();
requestAnimationFrame(frame);

// handy for debugging from the console
window.warkot = { drone, world, input, settings, get state() { return state; } };
