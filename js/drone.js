import * as THREE from '../vendor/three.min.js';

const G = 9.81, MAX_THRUST = 4 * G, RADIUS = 0.25, STEP = 1 / 240;
const HOVER = G / MAX_THRUST;
const MAX_TILT = THREE.MathUtils.degToRad(55);
const rad = THREE.MathUtils.degToRad;
const AIM_LIMIT = rad(80), DART_SPEED = 22, DIVE_SPEED = 20;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// spool: seconds for the motors to catch up. tilt / spin: how quickly angle / acro
// modes respond (higher is snappier). drag: sideways air braking (lower carries further).
export const WEIGHTS = {
  light: { spool: 0.07, tilt: 7, spin: 17, drag: 0.1 },
  medium: { spool: 0.15, tilt: 4.5, spin: 11, drag: 0.065 },
  heavy: { spool: 0.24, tilt: 3, spin: 7, drag: 0.04 },
};
const START = new THREE.Vector3(0, 0.5 + RADIUS, 0);

const v = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler();
const expo = (x, k) => x * (1 - k) + x * x * x * k;

export class Drone {
  constructor() {
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.rates = new THREE.Vector3();
    this.reset();
  }

  reset() {
    this.pos.copy(START);
    this.vel.set(0, 0, 0);
    this.rates.set(0, 0, 0);
    this.quat.identity();
    this.heading = 0;
    this.throttle = 0;
    this.motor = 0; // actual thrust, which trails the throttle
    this.armed = false;
    this.live = false; // throttle stays at idle until the stick is moved after arming
    this.diving = false;
    this.recover = 0;
    this.takeoff = true;
    this.aimPitch = this.goalPitch = 0;
    this.goalYaw = 0;
    this.aimRates = { yaw: 0, pitch: 0 };
  }

  arm(on) {
    this.armed = on;
    this.live = false;
    this.armStick = null;
    this.diving = false;
    this.recover = 0;
    this.takeoff = true;
  }

  // raw: throttle stick in -1..1 (or null for a non-sprung 0..1 touch value)
  setThrottle(input, mode, dart) {
    let t = input.throttle01;
    if (t === null) {
      const s = input.throttle;
      t = mode === 'zero' ? Math.max(0, s)
        : dart ? (s + 1) / 2 // for the Dart the stick sets speed, so it is linear
        : s <= 0 ? HOVER * (1 + s) : HOVER + (1 - HOVER) * expo(s, 0.5);
    }
    if (this.armStick === null) this.armStick = t;
    if (Math.abs(t - this.armStick) > 0.03) this.live = true;
    this.throttle = this.armed && this.live ? t : 0;
  }

  // returns null, 'tv' or 'crash'
  update(dt, input, settings, world) {
    const dart = settings.drone === 'dart';
    this.setThrottle(input, settings.throttle, dart);
    const dive = !dart && !!input.dive && this.armed && this.live && this.pos.y > 1.5;
    if (dive && !this.diving) this.startDive(world);
    if (!dive && this.diving) this.recover = 0.6; // level out after letting go
    this.diving = dive;
    const n = Math.max(1, Math.ceil(dt / STEP));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const hit = this.step(h, input, settings, world);
      if (hit) return hit;
    }
    return null;
  }

  // point the aim where the body points now
  syncAim() {
    v.set(0, 0, -1).applyQuaternion(this.quat);
    this.aimPitch = Math.asin(THREE.MathUtils.clamp(v.y, -1, 1));
    if (Math.abs(v.y) < 0.95) this.heading = Math.atan2(-v.x, -v.z);
  }

  // dive at the television if it is below and roughly ahead, otherwise straight down the current heading
  startDive(world) {
    this.syncAim();
    this.aimRates.yaw = this.aimRates.pitch = 0;
    this.goalYaw = this.heading;
    this.goalPitch = rad(-45);
    this.lock = false;
    if (!world.tvPos) return;
    v.subVectors(world.tvPos, this.pos);
    const bearing = Math.atan2(-v.x, -v.z);
    this.lock = v.y < 0 && Math.abs(wrap(bearing - this.heading)) < rad(35);
  }

  // while locked, keep the nose on the television; touching the sticks takes over
  track(input, target) {
    if (Math.abs(input.pitch) + Math.abs(input.roll) + Math.abs(input.yaw) > 0.25) this.lock = false;
    if (!this.lock) return;
    v.subVectors(target, this.pos);
    this.goalYaw = Math.atan2(-v.x, -v.z);
    this.goalPitch = Math.max(-AIM_LIMIT, Math.atan2(v.y, Math.hypot(v.x, v.z)));
  }

  // Dart and dive: the sticks aim the nose and the drone flies where it points
  guided(h, input, weight, speed) {
    const k = 1 - Math.exp(-weight.spin * h);
    const turn = THREE.MathUtils.clamp(input.yaw + input.roll, -1, 1);
    const r = this.aimRates;
    r.yaw += (-expo(turn, 0.4) * rad(100) - r.yaw) * k;
    r.pitch += (-expo(input.pitch, 0.4) * rad(75) - r.pitch) * k;
    this.goalYaw += r.yaw * h;
    this.goalPitch = THREE.MathUtils.clamp(this.goalPitch + r.pitch * h, -AIM_LIMIT, AIM_LIMIT);
    const ease = 1 - Math.exp(-(this.diving ? 10 : 6) * h);
    this.heading += wrap(this.goalYaw - this.heading) * ease;
    this.aimPitch += (this.goalPitch - this.aimPitch) * ease;
    e.set(this.aimPitch, this.heading, r.yaw * 0.25, 'YXZ'); // bank into turns
    this.quat.setFromEuler(e);

    v.set(0, 0, -speed).applyQuaternion(this.quat);
    if (this.takeoff && !this.diving) {
      // lift off the pad by itself so it does not skid along the ground
      if (this.pos.y < 3) v.y = Math.max(v.y, 4);
      else this.takeoff = false;
    }
    this.vel.lerp(v, 1 - Math.exp(-(this.diving ? 7 : weight.tilt * 0.7) * h));
    this.pos.addScaledVector(this.vel, h);
  }

  step(h, input, settings, world) {
    const weight = WEIGHTS[settings.weight] || WEIGHTS.medium;
    this.motor += (this.throttle - this.motor) * (1 - Math.exp(-h / weight.spool));
    const dart = settings.drone === 'dart';
    const flying = this.armed && this.live;
    const guided = flying && (dart || this.diving);
    this.recover = Math.max(0, this.recover - h);
    if (guided) {
      const speed = dart ? this.throttle * DART_SPEED : Math.max(DIVE_SPEED, this.vel.length());
      if (this.diving) this.track(input, world.tvPos);
      this.guided(h, input, weight, speed);
    } else if (flying && this.recover > 0) {
      e.set(0, this.heading, 0, 'YXZ');
      this.quat.slerp(q.setFromEuler(e), 1 - Math.exp(-weight.tilt * h));
      this.rates.set(0, 0, 0);
    } else if (flying) {
      const max = THREE.MathUtils.degToRad(settings.rate);
      const yawRate = -expo(input.yaw, 0.55) * max * 0.45;
      const k = 1 - Math.exp(-weight.spin * h);
      if (settings.mode === 'angle') {
        this.rates.set(0, this.rates.y + (yawRate - this.rates.y) * k, 0);
        this.heading += this.rates.y * h;
        e.set(-expo(input.pitch, 0.45) * MAX_TILT, this.heading, -expo(input.roll, 0.45) * MAX_TILT, 'YXZ');
        this.quat.slerp(q.setFromEuler(e), 1 - Math.exp(-weight.tilt * h));
      } else {
        this.rates.x += (-expo(input.pitch, 0.75) * max - this.rates.x) * k;
        this.rates.y += (yawRate - this.rates.y) * k;
        this.rates.z += (-expo(input.roll, 0.75) * max - this.rates.z) * k;
        const len = this.rates.length();
        if (len > 1e-6) this.quat.multiply(q.setFromAxisAngle(v.copy(this.rates).divideScalar(len), len * h)).normalize();
        // remember the heading so switching to angle mode does not spin the drone
        v.set(0, 0, -1).applyQuaternion(this.quat);
        if (Math.abs(v.y) < 0.95) this.heading = Math.atan2(-v.x, -v.z);
      }
    }

    if (!guided) {
      const thrust = this.motor * MAX_THRUST;
      v.set(0, thrust, 0).applyQuaternion(this.quat);
      v.y -= G;
      const speed = this.vel.length();
      const side = weight.drag * (1 + 0.1 * speed);
      v.x -= this.vel.x * side;
      v.z -= this.vel.z * side;
      v.y -= this.vel.y * (0.12 + 0.012 * speed);
      this.vel.addScaledVector(v, h);
      this.pos.addScaledVector(this.vel, h);
    }

    if (world.tvBox.distanceToPoint(this.pos) < RADIUS) return 'tv';

    if (this.pos.y < RADIUS) {
      const impact = this.vel.length();
      this.pos.y = RADIUS;
      if (impact > 9) return 'crash';
      this.land(h, dart);
    }
    for (const b of world.colliders) {
      if (b.distanceToPoint(this.pos) >= RADIUS) continue;
      b.clampPoint(this.pos, v);
      const normal = v.subVectors(this.pos, v);
      const d = normal.length();
      if (d < 1e-6) return 'crash';
      normal.divideScalar(d);
      const into = this.vel.dot(normal);
      if (into < -9) return 'crash';
      this.pos.addScaledVector(normal, RADIUS - d);
      if (into < 0) this.vel.addScaledVector(normal, -into * 1.3);
      if (normal.y > 0.7) this.land(h, dart);
    }
    if (this.pos.length() > 600 || this.pos.y > 200) return 'crash';
    return null;
  }

  // friction, and settle level when resting with no thrust
  land(h, dart) {
    if (this.vel.y < 0) this.vel.y = 0;
    this.vel.multiplyScalar(Math.exp(-6 * h));
    if (dart) {
      if (!this.armed || !this.live || this.throttle < 0.05) this.takeoff = true;
    } else if (this.throttle < HOVER) {
      e.set(0, this.heading, 0, 'YXZ');
      this.quat.slerp(q.setFromEuler(e), 1 - Math.exp(-10 * h));
    }
  }
}
