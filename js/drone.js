import * as THREE from '../vendor/three.min.js';

const G = 9.81, MAX_THRUST = 4 * G, RADIUS = 0.25, STEP = 1 / 240;
const HOVER = G / MAX_THRUST;
const MAX_TILT = THREE.MathUtils.degToRad(35);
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
  }

  arm(on) {
    this.armed = on;
    this.live = false;
    this.armStick = null;
  }

  // raw: throttle stick in -1..1 (or null for a non-sprung 0..1 touch value)
  setThrottle(input, mode) {
    let t = input.throttle01;
    if (t === null) {
      const s = input.throttle;
      t = mode === 'zero' ? Math.max(0, s) : s <= 0 ? HOVER * (1 + s) : HOVER + (1 - HOVER) * expo(s, 0.5);
    }
    if (this.armStick === null) this.armStick = t;
    if (Math.abs(t - this.armStick) > 0.03) this.live = true;
    this.throttle = this.armed && this.live ? t : 0;
  }

  // returns null, 'tv' or 'crash'
  update(dt, input, settings, world) {
    this.setThrottle(input, settings.throttle);
    const n = Math.max(1, Math.ceil(dt / STEP));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const hit = this.step(h, input, settings, world);
      if (hit) return hit;
    }
    return null;
  }

  step(h, input, settings, world) {
    const weight = WEIGHTS[settings.weight] || WEIGHTS.medium;
    this.motor += (this.throttle - this.motor) * (1 - Math.exp(-h / weight.spool));
    if (this.armed && this.live) {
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

    if (world.tvBox.distanceToPoint(this.pos) < RADIUS) return 'tv';

    if (this.pos.y < RADIUS) {
      const impact = this.vel.length();
      this.pos.y = RADIUS;
      if (impact > 9) return 'crash';
      this.land(h);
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
      if (normal.y > 0.7) this.land(h);
    }
    if (this.pos.length() > 600 || this.pos.y > 200) return 'crash';
    return null;
  }

  // friction, and settle level when resting with no thrust
  land(h) {
    if (this.vel.y < 0) this.vel.y = 0;
    this.vel.multiplyScalar(Math.exp(-6 * h));
    if (this.throttle < HOVER) {
      e.set(0, this.heading, 0, 'YXZ');
      this.quat.slerp(q.setFromEuler(e), 1 - Math.exp(-10 * h));
    }
  }
}
