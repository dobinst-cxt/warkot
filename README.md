# Warkot (beta)

A first-person FPV drone simulator in the browser. Fly through a dreamscape, find the old television, and fly into it.

## Play

Enable GitHub Pages (Settings → Pages → Deploy from a branch → `main`, `/ (root)`), then open
https://dobinst-cxt.github.io/warkot/

To run it locally: `python3 -m http.server` in this folder, then open http://localhost:8000.
Opening `index.html` directly from disk will not work.

## Drones

- **Quad:** realistic. Hold dive to drop nose-first. If the television is below and ahead, the dive locks onto it; moving a stick takes over. Let go to level out.
- **Dart:** flies wherever you point it. Right stick aims, left stick sets speed.

## Controls

| Action | PS5 | Phone | Keyboard |
|---|---|---|---|
| Throttle / yaw | Left stick | Left half of screen | W S / A D |
| Pitch / roll | Right stick | Right half, or gyro tilt | Arrows |
| Arm | R1 | ARM | Space |
| Angle / acro | L1 | MODE | M |
| Dive (quad) | hold R2 | DIVE (toggle) | hold Shift |
| Reset | △ | RESET | R |
| Recenter gyro | □ | CENTER | |
| Menu | Options | MENU | Esc |

Gyro (phones) has two settings: **tilt** replaces the right stick, **head-look** moves the camera like goggles.
Motion sensors and controllers need HTTPS, which GitHub Pages provides.

## Code

Plain HTML and JavaScript, no build step. `js/world.js` scenery, `js/drone.js` flight physics,
`js/input.js` controls, `js/video.js` PS1 / analog look, `js/audio.js` synthesised sound.
[three.js](https://threejs.org) (MIT) is included in `vendor/`.
