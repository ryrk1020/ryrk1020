// Two ways to see the stadium: a photograph for the README, and a view you can turn and point at.
import * as THREE from 'three';
import { OrbitControls } from './three/OrbitControls.js';
import { SHAPE, buildStadium, faceViewer, fit, outline } from './model.js';
import { Studio } from './studio.js';

const EXPOSURES = 56, LENS = 23;
const SHOTS = {
  'contribution-stadium': { width: 846, height: 480, ratio: 1.8, elevation: 30, signs: 1, board: 1 },
  'contribution-stadium-phone': { width: 343, height: 274, ratio: 2.5, elevation: 32, signs: 1.7, board: 1.6 },
};

export const wording = day => ({
  count: `${day.count || 'No'} open-source contribution${day.count === 1 ? '' : 's'}`,
  date: day.date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }),
});

export function photograph(data) {
  return Object.entries(SHOTS).map(([name, shot]) => {
    const stadium = buildStadium(data, { ...shot, busiest: true }), camera = new THREE.PerspectiveCamera(LENS, shot.width / shot.height, 5, 140);
    stadium.scene.updateMatrixWorld(true);
    fit(camera, outline(stadium), shot); faceViewer(stadium, camera);
    const studio = new Studio(document.createElement('canvas'), stadium.scene, camera);
    studio.resize(shot.width, shot.height, shot.ratio);
    for (let i = 0; i < EXPOSURES; i++) studio.expose();
    studio.develop();
    const photo = { name, total: stadium.total, url: studio.renderer.domElement.toDataURL('image/webp', 0.78) };
    studio.renderer.dispose();
    return photo;
  });
}

export function explore(data, { canvas, tip, list, reset, hint }) {
  const small = Math.min(innerWidth, innerHeight) < 560, stadium = buildStadium(data, small ? { signs: 1.5, board: 1.4 } : {});
  const camera = new THREE.PerspectiveCamera(LENS, 1, 2, 160), studio = new Studio(canvas, stadium.scene, camera), controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enablePan: false, enableDamping: !matchMedia('(prefers-reduced-motion: reduce)').matches, dampingFactor: 0.08, rotateSpeed: 0.55, minPolarAngle: 0.25, maxPolarAngle: 1.45 });
  stadium.scene.updateMatrixWorld(true);

  const active = stadium.towers.map(mesh => mesh.userData.day), towerOf = new Map(stadium.towers.map(mesh => [mesh.userData.day, mesh]));
  let ratio = Math.min(devicePixelRatio || 1, 2), moved = -1e9, queued = false, last = 0, slow = 0, hovered = null, pinned = null, shown = null;

  // --- picture: quick frames while turning, then exposures that settle into the finished photograph
  const wake = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };
  const settled = () => Math.min(1, studio.count / 14);
  function frame(now) {
    queued = false;
    controls.update();
    if (now - moved < 160) {
      if (now - last < 400 && (slow = slow * 0.85 + (now - last) * 0.15) > 48 && ratio > 0.75) { ratio = Math.max(0.75, ratio * 0.75); slow = 0; studio.resize(canvas.clientWidth, canvas.clientHeight, ratio); }
      faceViewer(stadium, camera); studio.reset(); studio.glance(); studio.mark(towerOf.get(shown)); studio.develop(0); place(); wake();
    } else if (studio.count < EXPOSURES) { studio.expose(); studio.develop(settled()); wake(); }
    last = now;
  }
  const touch = () => { moved = performance.now(); wake(); };
  controls.addEventListener('change', touch);

  function frameAll() {
    const w = canvas.clientWidth, h = canvas.clientHeight, glide = controls.enableDamping; camera.aspect = w / h;
    controls.enableDamping = false; controls.update(); // drop any spin that is still going
    const { target, distance } = fit(camera, outline(stadium), { elevation: w < h ? 50 : 31, azimuth: 0, margin: w < h ? 0.03 : 0.09 });
    controls.target.copy(target); controls.minDistance = distance * 0.25; controls.maxDistance = distance * 1.25; controls.update(); controls.enableDamping = glide;
    studio.resize(w, h, ratio); touch();
  }

  // --- pointing: which day is under the pointer
  const ray = new THREE.Raycaster(), spot = new THREE.Vector2(), solid = [...stadium.towers, stadium.bowl], point = new THREE.Vector3();
  const onScreen = v => { point.copy(v).project(camera); return [(point.x + 1) / 2 * canvas.clientWidth, (1 - point.y) / 2 * canvas.clientHeight]; };
  const topOf = day => new THREE.Vector3(day.r * Math.cos(day.a), day.y + day.height, day.r * Math.sin(day.a));
  function dayAt(x, y, reach) {
    spot.set(x / canvas.clientWidth * 2 - 1, 1 - y / canvas.clientHeight * 2); ray.setFromCamera(spot, camera);
    const hit = ray.intersectObjects(solid, true)[0];
    if (hit?.object.userData.day) return hit.object.userData.day;
    if (reach) { // fingers are wider than towers
      const near = active.map(day => { const [a, b] = onScreen(topOf(day)), [c, d] = onScreen(topOf({ ...day, height: 0 })), t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2 || 1))); return [Math.hypot(x - a - t * (c - a), y - b - t * (d - b)), day]; }).sort((p, q) => p[0] - q[0])[0];
      if (near && near[0] < reach) return near[1];
    }
    if (!hit) return null;
    const { start, inner, lane, lanes } = SHAPE, r = Math.hypot(hit.point.x, hit.point.z); let a = Math.atan2(hit.point.z, hit.point.x);
    while (a < start) a += 2 * Math.PI;
    const week = Math.floor((a - start) / stadium.step), row = Math.floor((r - inner) / lane);
    return row < 0 || row >= lanes ? null : stadium.days.find(d => d.week === week && d.lane === row) || null;
  }

  // --- the plate that names the day
  function place() {
    if (!shown) return;
    const [x, y] = onScreen(topOf(shown)), half = tip.offsetWidth / 2 + 8;
    tip.style.transform = `translate(${Math.round(Math.max(half, Math.min(canvas.clientWidth - half, x)) - tip.offsetWidth / 2)}px, ${Math.round(Math.max(8, y - tip.offsetHeight - 14))}px)`;
  }
  function show() {
    const day = pinned || hovered;
    if (day === shown) return;
    shown = day; tip.hidden = !day;
    if (day) { const { count, date } = wording(day); tip.children[0].textContent = count; tip.children[1].textContent = date; tip.classList.toggle('quiet', !day.count); place(); }
    for (const b of list.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.day === day?.key));
    studio.mark(towerOf.get(day)); studio.develop(settled());
  }

  let down = null;
  canvas.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || e.buttons) return; hovered = dayAt(e.offsetX, e.offsetY); canvas.style.cursor = hovered?.count ? 'pointer' : ''; show(); });
  canvas.addEventListener('pointerleave', () => { hovered = null; show(); });
  canvas.addEventListener('pointerdown', e => { down = [e.offsetX, e.offsetY]; hint.classList.add('gone'); });
  canvas.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.offsetX - down[0], e.offsetY - down[1]) > 6) return;
    const day = dayAt(e.offsetX, e.offsetY, e.pointerType === 'mouse' ? 0 : 24);
    pinned = day && day !== pinned ? day : null; hovered = e.pointerType === 'mouse' ? day : null; show();
  });
  canvas.addEventListener('keydown', e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (step && active.length) { const i = active.indexOf(shown); pinned = active[i < 0 ? (step > 0 ? 0 : active.length - 1) : (i + step + active.length) % active.length]; e.preventDefault(); show(); }
    if (e.key === 'Escape') { pinned = hovered = null; show(); }
  });

  for (const day of [...active].reverse()) {
    const b = Object.assign(document.createElement('button'), { type: 'button' }), { date } = wording(day);
    b.dataset.day = day.key; b.append(Object.assign(document.createElement('span'), { textContent: date }), Object.assign(document.createElement('b'), { textContent: day.count }));
    b.addEventListener('click', () => { pinned = pinned === day ? null : day; hovered = null; show(); });
    list.append(b);
  }
  reset.addEventListener('click', frameAll);
  new ResizeObserver(frameAll).observe(canvas);
  frameAll();
  return { stadium, locate: key => { const day = stadium.days.find(d => d.key === key); return onScreen(topOf({ ...day, height: day.height * 0.6 })); }, progress: () => studio.count / EXPOSURES };
}
