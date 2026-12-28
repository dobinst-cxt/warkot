import * as THREE from '../vendor/three.min.js';

const DEAD = 0.07;
const dz = (x) => (Math.abs(x) < DEAD ? 0 : (x - Math.sign(x) * DEAD) / (1 - DEAD));
const clamp = (x, a = -1, b = 1) => Math.min(b, Math.max(a, x));
const TRAVEL = 80;

export class Input {
  constructor(onAction) {
    this.onAction = onAction;
    this.keys = new Set();
    this.keyThrottle = 0;
    this.prevButtons = [];
    this.touchThrottle = 0;
    this.touchDive = false;
    this.left = { x: 0 };
    this.right = { x: 0, y: 0 };
    this.source = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
    this.pad = null;
    this.gyro = null;
    this.gyroRef = null;
    this.bindKeys();
    this.bindTouch();
    addEventListener('deviceorientation', (ev) => this.onOrientation(ev));
  }

  bindKeys() {
    const actions = { Space: 'arm', KeyM: 'mode', KeyR: 'reset', Escape: 'menu' };
    addEventListener('keydown', (ev) => {
      if (/INPUT|SELECT|BUTTON/.test(ev.target.tagName) && ev.code !== 'Escape') return;
      if (actions[ev.code] && !ev.repeat) this.onAction(actions[ev.code]);
      if (/^(Arrow|Space|Shift|Key[WASDF])/.test(ev.code)) { ev.preventDefault(); this.source = 'keys'; }
      this.keys.add(ev.code);
    });
    addEventListener('keyup', (ev) => this.keys.delete(ev.code));
    addEventListener('blur', () => this.keys.clear());
  }

  bindTouch() {
    for (const side of ['l', 'r']) {
      const zone = document.getElementById('zone-' + side);
      const stick = document.getElementById('stick-' + side);
      const knob = stick.firstElementChild;
      let id = null, ox = 0, oy = 0, t0 = 0;
      const show = (x, y) => { knob.style.transform = `translate(${x * TRAVEL}px, ${-y * TRAVEL}px)`; };
      const rest = () => {
        stick.style.left = stick.style.top = '';
        if (side === 'l') { this.left.x = 0; show(0, this.touchThrottle * 2 - 1); }
        else { this.right.x = this.right.y = 0; show(0, 0); }
      };
      zone.addEventListener('pointerdown', (ev) => {
        if (id !== null) return;
        id = ev.pointerId;
        zone.setPointerCapture(id);
        this.source = 'touch';
        ox = ev.clientX; oy = ev.clientY; t0 = this.touchThrottle;
        const r = zone.getBoundingClientRect();
        stick.style.left = `${ox - r.left}px`;
        stick.style.top = `${oy - r.top}px`;
      });
      zone.addEventListener('pointermove', (ev) => {
        if (ev.pointerId !== id) return;
        const x = clamp((ev.clientX - ox) / TRAVEL), y = (oy - ev.clientY) / TRAVEL;
        if (side === 'l') {
          // throttle stays where you leave it, like a real transmitter
          this.touchThrottle = clamp(t0 + y / 2, 0, 1);
          this.left.x = x;
          show(x, this.touchThrottle * 2 - 1);
        } else {
          this.right.x = x; this.right.y = clamp(y);
          show(this.right.x, this.right.y);
        }
      });
      const end = (ev) => { if (ev.pointerId === id) { id = null; rest(); } };
      zone.addEventListener('pointerup', end);
      zone.addEventListener('pointercancel', end);
      (this.rests ||= []).push(rest);
      rest();
    }
    for (const b of document.querySelectorAll('[data-act]')) {
      b.addEventListener('pointerdown', (ev) => { ev.preventDefault(); this.source = 'touch';
        if (b.dataset.act === 'dive') this.setTouchDive(!this.touchDive);
        else this.onAction(b.dataset.act);
      });
    }
  }

  resetThrottle() {
    this.touchThrottle = 0;
    this.keyThrottle = 0;
    this.setTouchDive(false);
    this.rests.forEach((r) => r());
  }

  // on touch, DIVE is a toggle so both thumbs stay on the sticks
  setTouchDive(on) {
    this.touchDive = on;
    document.getElementById('b-dive').classList.toggle('on', on);
  }

  // Must be called from a tap: iOS only grants motion access that way.
  async enableGyro() {
    const D = window.DeviceOrientationEvent;
    if (!D) return false;
    if (typeof D.requestPermission === 'function') {
      try { return (await D.requestPermission()) === 'granted'; } catch { return false; }
    }
    return true;
  }

  onOrientation(ev) {
    if (ev.beta === null) return;
    const rad = THREE.MathUtils.degToRad;
    const orient = rad(screen.orientation?.angle ?? window.orientation ?? 0);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(ev.beta), rad(ev.alpha || 0), -rad(ev.gamma), 'YXZ'));
    q.multiply(new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2));
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -orient));
    // gravity in screen coordinates (no compass drift for tilt steering)
    const g = new THREE.Vector3(0, -1, 0).applyQuaternion(q.clone().invert());
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    this.gyro = {
      pitch: Math.atan2(-g.z, -g.y),
      roll: Math.asin(clamp(g.x)),
      yaw: Math.atan2(-f.x, -f.z),
      elev: Math.asin(clamp(f.y)),
    };
  }

  recenter() { this.gyroRef = this.gyro && { ...this.gyro }; }

  pollPad() {
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    const pad = pads.find((p) => p.mapping === 'standard') || pads[0] || null;
    this.pad = pad;
    if (!pad) { this.prevButtons = []; return; }
    const map = { 0: 'confirm', 2: 'recenter', 3: 'reset', 4: 'mode', 5: 'arm', 9: 'menu' };
    pad.buttons.forEach((b, i) => {
      if (b.pressed && !this.prevButtons[i]) {
        this.source = 'pad';
        if (map[i]) this.onAction(map[i]);
      }
      this.prevButtons[i] = b.pressed;
    });
    if (pad.axes.some((a) => Math.abs(a) > 0.3)) this.source = 'pad';
  }

  read(dt, gyroMode) {
    const out = { throttle: 0, throttle01: null, yaw: 0, pitch: 0, roll: 0, lookYaw: 0, lookPitch: 0, dive: false };
    const k = (c) => (this.keys.has(c) ? 1 : 0);
    if (this.source === 'pad' && this.pad) {
      const a = this.pad.axes;
      out.yaw = dz(a[0] || 0);
      out.throttle = dz(-(a[1] || 0));
      out.roll = dz(a[2] || 0);
      out.pitch = dz(-(a[3] || 0));
      out.dive = (this.pad.buttons[7]?.value ?? 0) > 0.4 || !!this.pad.buttons[7]?.pressed;
    } else if (this.source === 'touch') {
      out.throttle01 = this.touchThrottle;
      out.yaw = dz(this.left.x);
      out.roll = dz(this.right.x);
      out.pitch = dz(this.right.y);
      out.dive = this.touchDive;
    } else {
      this.keyThrottle = clamp(this.keyThrottle + (k('KeyW') - k('KeyS')) * dt * 0.7, 0, 1);
      out.throttle01 = this.keyThrottle;
      out.yaw = k('KeyD') - k('KeyA');
      out.roll = k('ArrowRight') - k('ArrowLeft');
      out.pitch = k('ArrowUp') - k('ArrowDown');
      out.dive = !!(k('ShiftLeft') || k('ShiftRight') || k('KeyF'));
    }

    if (gyroMode !== 'off' && this.gyro) {
      if (!this.gyroRef) this.recenter();
      const g = this.gyro, r = this.gyroRef;
      const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
      if (gyroMode === 'tilt') {
        const full = THREE.MathUtils.degToRad(40);
        out.pitch = dz(clamp(wrap(g.pitch - r.pitch) / full));
        out.roll = dz(clamp(wrap(g.roll - r.roll) / full));
      } else {
        out.lookYaw = clamp(wrap(g.yaw - r.yaw), -2, 2);
        out.lookPitch = clamp(g.elev - r.elev, -1.2, 1.2);
      }
    }
    return out;
  }
}
