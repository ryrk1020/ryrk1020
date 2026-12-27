// The stadium: one seating block per day, one sector per week, a tower on every active day.
// Units are arbitrary; angles run clockwise seen from above, and z points at the viewer.
import * as THREE from 'three';

const { PI, cos, sin, sqrt, max, min, floor, round } = Math;
const rad = degrees => degrees * PI / 180;
const DAY = 864e5;

export const SHAPE = {
  start: rad(66), sweep: rad(338), // the year begins and ends at the opening, front right
  inner: 5.8, lane: 0.6, lanes: 7, rows: 4,
  floor: 0.34, rise: 0.12, // height of the first lane, and how much each lane climbs
  tower: 3.4, full: 120, // tallest tower, and the daily count that is enough to reach it
};
const { start, sweep, inner, lane, lanes, rows, floor: base, rise } = SHAPE;
const outer = inner + lane * lanes, end = start + sweep;
const at = (r, a, y = 0) => new THREE.Vector3(r * cos(a), y, r * sin(a));

export const PALETTE = {
  plinth: '#1f2836', concrete: '#8f979f', dark: '#222a35', steel: '#c9d2da',
  seats: ['#1f3a69', '#2b4d85'], turf: ['#23503c', '#2b5e47'], paint: '#dfe9e4',
  towers: ['#8a4713', '#cc6f16', '#ee9c2f', '#ffd690'], sign: '#e9ece8', ink: '#14213a', led: '#ffc46b',
};

// --- data -------------------------------------------------------------------------------------

export function readDays({ first, last, days }) {
  const list = [], from = Date.parse(first + 'T00:00:00Z'), to = Date.parse(last + 'T00:00:00Z');
  let week = -1;
  for (let t = from; t <= to; t += DAY) {
    const date = new Date(t), lane = date.getUTCDay();
    if (week < 0 || lane === 0) week++;
    list.push({ date, key: date.toISOString().slice(0, 10), lane, week, count: days[date.toISOString().slice(0, 10)] || 0 });
  }
  const step = sweep / (week + 1), busy = list.map(d => d.count).filter(Boolean).sort((a, b) => a - b);
  const quarters = [1, 2, 3].map(q => busy[floor(busy.length * q / 4)]), peak = busy.at(-1) || 0;
  for (const d of list) {
    d.a0 = start + d.week * step; d.a1 = d.a0 + step; d.a = d.a0 + step / 2;
    d.r0 = inner + d.lane * lane; d.r1 = d.r0 + lane; d.r = d.r0 + lane / 2;
    d.y = base + d.lane * rise;
    d.height = d.count ? SHAPE.tower * sqrt(d.count / max(peak, SHAPE.full)) : 0;
    d.level = d.count ? quarters.filter(q => d.count > q).length : -1;
  }
  return { days: list, step, peak, total: busy.reduce((a, b) => a + b, 0) };
}

// --- geometry helpers -------------------------------------------------------------------------

/** Revolve a profile of [radius, height] points; every segment keeps its own crisp edge. */
function revolve(profile, a0 = 0, a1 = 2 * PI, segments = 180) {
  const position = [], normal = [], uv = [], index = [];
  for (let i = 0; i + 1 < profile.length; i++) {
    const [r0, y0] = profile[i], [r1, y1] = profile[i + 1], l = Math.hypot(r1 - r0, y1 - y0) || 1;
    const nr = -(y1 - y0) / l, ny = (r1 - r0) / l, offset = position.length / 3;
    for (let s = 0; s <= segments; s++) {
      const a = a0 + (a1 - a0) * s / segments, c = cos(a), z = sin(a);
      position.push(r0 * c, y0, r0 * z, r1 * c, y1, r1 * z);
      normal.push(nr * c, ny, nr * z, nr * c, ny, nr * z);
      uv.push(a * r0, 0, a * r1, l);
      if (s) { const k = offset + s * 2; index.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** A block standing on a piece of ring, with rounded edges that catch the light. */
function ringBlock(r0, r1, a0, a1, height, bevel = 0.03) {
  const s = new THREE.Shape(), n = 5, b = bevel;
  for (let i = 0; i <= n; i++) { const a = a0 + b / r0 + (a1 - a0 - 2 * b / r0) * i / n; s[i ? 'lineTo' : 'moveTo']((r0 + b) * cos(a), -(r0 + b) * sin(a)); }
  for (let i = n; i >= 0; i--) { const a = a0 + b / r1 + (a1 - a0 - 2 * b / r1) * i / n; s.lineTo((r1 - b) * cos(a), -(r1 - b) * sin(a)); }
  const g = new THREE.ExtrudeGeometry(s, { depth: max(height - 2 * b, 0.01), bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 1 });
  return g.translate(0, 0, b).rotateX(-PI / 2);
}

function merge(parts) {
  const out = new THREE.BufferGeometry(), arrays = { position: [], normal: [] };
  for (const part of parts) { const g = part.index ? part.toNonIndexed() : part; for (const k in arrays) arrays[k].push(...g.attributes[k].array); }
  for (const k in arrays) out.setAttribute(k, new THREE.Float32BufferAttribute(arrays[k], 3));
  return out;
}

const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Repeatable noise, so two renders of the same day are the same picture. */
function random(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function canvasTexture(w, h, draw, colour = true) {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  draw(canvas.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(canvas);
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Fine grain for bump maps: cast concrete is never perfectly flat. */
function grain(size, strength, seed) {
  const t = canvasTexture(size, size, (g, w, h) => {
    const next = random(seed), image = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { const v = 128 + (next() - 0.5) * strength; image.data.set([v, v, v, 255], i * 4); }
    g.putImageData(image, 0, 0);
  }, false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// --- parts ------------------------------------------------------------------------------------

function terraces(material, day) {
  const profile = [[inner - 0.16, 0], [inner - 0.16, base + 0.1], [inner - 0.08, base + 0.1], [inner - 0.08, base]];
  const depth = lane / rows, step = rise / rows;
  for (let k = 0; k < lanes * rows; k++) profile.push([inner + k * depth, base + k * step], [inner + (k + 1) * depth, base + k * step], [inner + (k + 1) * depth, base + (k + 1) * step]);
  const top = base + lanes * rise;
  profile.push([outer + 0.12, top], [outer + 0.12, top + 0.2], [outer + 0.3, top + 0.2], [outer + 0.3, top - 0.02], [outer + 0.1, top - 0.02], [outer + 0.1, 0]);
  const group = new THREE.Group();
  const body = new THREE.Mesh(revolve(profile, start, end, 212), material);
  group.add(body);
  const s = new THREE.Shape(profile.map(([r, y]) => new THREE.Vector2(r, y))), size = 1024, k = size / (outer + 0.5 - inner);
  const planks = lettering => canvasTexture(size, 400, (g, w, h) => { // cast against boards, like the real thing
    const next = random(lettering ? 21 : 22); g.fillStyle = '#7d858e'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 26) { g.fillStyle = `rgba(${next() > 0.5 ? '255,255,255' : '0,0,0'},${0.02 + next() * 0.05})`; g.fillRect(0, y, w, 26); g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, y, w, 1.6); }
    if (lettering) { g.fillStyle = '#f1f3ef'; g.font = '700 92px Arial, Helvetica, sans-serif'; g.textAlign = 'right'; g.fillText(lettering, w - 120, h - 62); }
  });
  for (const [a, lettering] of [[start, ''], [end, day]]) { // close the two open ends of the horseshoe
    const g = new THREE.ShapeGeometry(s), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - inner + 0.2) * k / size, p.getY(i) * k / 400);
    const cap = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: planks(lettering), roughness: 0.9, side: THREE.DoubleSide }));
    cap.rotation.y = -a; group.add(cap);
  }
  return group;
}

function seating(days, step) {
  const pan = box(0.094, 0.016, 0.07, 0, 0.045, 0), back = box(0.094, 0.08, 0.014, 0, 0.085, 0.036).applyMatrix4(new THREE.Matrix4().makeRotationX(0.12));
  const geometry = merge([pan, back, box(0.02, 0.045, 0.05, 0, 0.022, 0)]);
  const spots = [], next = random(11), depth = lane / rows, colour = new THREE.Color();
  for (const d of days) {
    if (d.count) continue;
    for (let row = 0; row < rows; row++) {
      const r = d.r0 + (row + 0.55) * depth, y = d.y + row * rise / rows, usable = step * r - 0.13, n = floor(usable / 0.112);
      for (let i = 0; i < n; i++) spots.push([r, d.a0 + (0.065 + usable * (i + 0.5) / n) / r, y, d.date.getUTCMonth() % 2]);
    }
  }
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ roughness: 0.62 }), spots.length), o = new THREE.Object3D();
  spots.forEach(([r, a, y, month], i) => {
    o.position.copy(at(r, a, y)); o.rotation.set(0, PI / 2 - a, 0); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, colour.set(PALETTE.seats[month]).offsetHSL((next() - 0.5) * 0.012, (next() - 0.5) * 0.08, (next() - 0.5) * 0.045));
  });
  return mesh;
}

function facade(material) {
  const group = new THREE.Group(), top = base + lanes * rise, h = top - 0.1, count = 53 * 2;
  const fins = new THREE.InstancedMesh(box(0.07, h, 0.2), material, count + 1), o = new THREE.Object3D();
  for (let i = 0; i <= count; i++) { const a = start + sweep * i / count; o.position.copy(at(outer + 0.2, a, h / 2)); o.rotation.y = PI / 2 - a; o.updateMatrix(); fins.setMatrixAt(i, o.matrix); }
  group.add(fins, new THREE.Mesh(revolve([[outer + 0.36, 0], [outer + 0.36, 0.09], [outer + 0.1, 0.09]].reverse().map(p => p), start, end, 212), material));
  return group;
}

function pitch() {
  const R = inner - 0.3, size = 2048, k = size / 2 / R;
  const map = canvasTexture(size, size, (g, w) => {
    g.translate(w / 2, w / 2);
    for (let i = 9; i >= 0; i--) { g.fillStyle = PALETTE.turf[i % 2]; g.beginPath(); g.arc(0, 0, R * k * (i + 1) / 10, 0, 2 * PI); g.fill(); } // mown in rings
    const next = random(5); g.globalAlpha = 0.05;
    for (let i = 0; i < 90000; i++) { g.fillStyle = next() > 0.5 ? '#ffffff' : '#000000'; const a = next() * 2 * PI, r = sqrt(next()) * R * k; g.fillRect(r * cos(a), r * sin(a), 2, 5); }
    g.globalAlpha = 0.9; g.strokeStyle = PALETTE.paint; g.fillStyle = PALETTE.paint; g.lineWidth = 0.05 * k;
    g.beginPath(); g.arc(0, 0, (R - 0.35) * k, 0, 2 * PI); g.stroke();
    for (const r of [1.05, 2.75]) { g.beginPath(); g.arc(0, 0, r * k, 0, 2 * PI); g.stroke(); }
    g.beginPath(); g.ellipse(0, 0, 4.25 * k, 1.75 * k, rad(-28), 0, 2 * PI); g.stroke(); // the banner's orbit, with its body on it
    for (const [r, a] of [[0.1, null], [0.13, 2.45]]) { const x = a === null ? 0 : 4.25 * cos(a), y = a === null ? 0 : 1.75 * sin(a), t = rad(-28); g.beginPath(); g.arc((x * cos(t) - y * sin(t)) * k, (x * sin(t) + y * cos(t)) * k, r * k, 0, 2 * PI); g.fill(); }
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(R, 128).rotateX(-PI / 2), new THREE.MeshStandardMaterial({ map, roughness: 0.95, bumpMap: grain(512, 200, 3), bumpScale: 0.6 }));
  mesh.position.y = 0.05;
  return mesh;
}

function scoreboard({ total, first, last }) {
  const group = new THREE.Group(), w = 4.9, h = 1.72, cols = 196, lines = 69, dot = 11;
  const text = canvasTexture(cols * dot, lines * dot, (g, W, H) => {
    const small = Object.assign(document.createElement('canvas'), { width: cols, height: lines }), s = small.getContext('2d');
    s.fillStyle = '#000'; s.fillRect(0, 0, cols, lines); s.fillStyle = '#fff'; s.textBaseline = 'alphabetic';
    const n = total.toLocaleString('en-US'), noun = total === 1 ? 'contribution' : 'contributions';
    s.font = `700 ${n.length > 4 ? 40 : 54}px Arial, Helvetica, sans-serif`; s.fillText(n, 8, 54); const x = 8 + s.measureText(n).width + 9;
    s.font = '700 15px Arial, Helvetica, sans-serif'; ['open-source', noun, 'last 12 months'].forEach((line, i) => s.fillText(line, x, 22 + i * 18, cols - x - 5));
    const lit = s.getImageData(0, 0, cols, lines).data;
    g.fillStyle = '#07090c'; g.fillRect(0, 0, W, H);
    for (let y = 0; y < lines; y++) for (let c = 0; c < cols; c++) { const v = lit[(y * cols + c) * 4] / 255; g.fillStyle = v > 0.12 ? PALETTE.led : '#12151a'; g.globalAlpha = v > 0.12 ? 0.25 + 0.75 * v : 1; g.beginPath(); g.arc((c + 0.5) * dot, (y + 0.5) * dot, dot * 0.42, 0, 2 * PI); g.fill(); }
  });
  text.minFilter = THREE.LinearMipmapLinearFilter;
  const frame = new THREE.MeshStandardMaterial({ color: PALETTE.dark, roughness: 0.5, metalness: 0.4 });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: text, emissiveIntensity: 1.5, roughness: 0.35 }));
  face.position.z = 0.111;
  group.add(new THREE.Mesh(box(w + 0.16, h + 0.16, 0.2), frame), face);
  for (const x of [-1.6, 1.6]) group.add(new THREE.Mesh(box(0.12, 2.6, 0.12, x, -h / 2 - 1.2, -0.06), frame), new THREE.Mesh(box(0.07, 2.6, 0.07, x, -h / 2 - 1.2, -0.6).applyMatrix4(new THREE.Matrix4()), frame));
  return group;
}

/** A small enamel plate on a post. The plate turns to face the viewer; see faceViewer. */
function sign(words, tall, scale, colours = [PALETTE.sign, PALETTE.ink]) {
  const h = 0.56 * scale, px = 150, font = '700 108px Arial, Helvetica, sans-serif', ruler = document.createElement('canvas').getContext('2d');
  ruler.font = font;
  const w = h * (ruler.measureText(words).width + 74) / px, group = new THREE.Group(), plate = new THREE.Group();
  const map = canvasTexture(round(px * w / h), px, (g, W, H) => { g.fillStyle = colours[0]; g.fillRect(0, 0, W, H); g.fillStyle = colours[1]; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(words, W / 2, H / 2 + 7); });
  const enamel = new THREE.MeshStandardMaterial({ map, roughness: 0.5, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.22 }), edge = new THREE.MeshStandardMaterial({ color: colours[0], roughness: 0.6 });
  plate.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), [edge, edge, edge, edge, enamel, enamel]));
  plate.position.y = tall - h / 2;
  const steel = new THREE.MeshStandardMaterial({ color: PALETTE.steel, roughness: 0.35, metalness: 0.7 });
  group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.022 * scale, 0.026 * scale, tall, 12).translate(0, tall / 2, -0.03), steel), plate);
  group.userData = { plate, w };
  return group;
}

/** The day's count, painted on the roof of its tower and turned towards the front. */
function stencil(d, inks) {
  const words = d.count.toLocaleString('en-US'), dark = d.level > 1, key = words + dark, px = 128, room = min(d.r1 - d.r0, d.r * (d.a1 - d.a0)) - 0.2, h = min(0.34, room / (0.3 + 0.56 * words.length) * 1.1);
  if (!inks.has(key)) {
    const map = canvasTexture(px * 2, px, (g, W, H) => { g.fillStyle = dark ? '#3b2006' : '#ffe6c2'; g.font = '700 118px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(words, W / 2, H / 2 + 8, W); });
    inks.set(key, new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }));
  }
  const paint = new THREE.Mesh(new THREE.PlaneGeometry(h * 2, h).rotateX(-PI / 2), inks.get(key));
  paint.position.copy(at(d.r, d.a, d.y + d.height + 0.004)); paint.userData.flat = true;
  return paint;
}

function monthSigns(days, scale) {
  const months = new Map(), signs = [];
  for (const d of days) { const k = d.key.slice(0, 7); months.set(k, [...(months.get(k) || []), d.a]); }
  for (const [key, angles] of months) {
    if (angles.length < 15) continue;
    const a = angles.reduce((x, y) => x + y) / angles.length, name = new Date(key + '-01T00:00:00Z').toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    const post = sign(name, (1.95 - 0.6 * max(0, sin(a))) * (1 + (scale - 1) * 0.45), scale);
    post.position.copy(at(outer + 0.9, a)); signs.push(post);
  }
  return signs;
}

/** Turn the signs to the viewer, each plate hanging on the side away from the stands. */
export function faceViewer(stadium, camera) {
  const turn = Math.atan2(camera.position.x, camera.position.z), right = new THREE.Vector3(cos(turn), 0, -sin(turn));
  for (const s of stadium.signs) {
    s.rotation.y = turn;
    const side = max(-1, min(1, s.position.dot(right) / 3.5));
    s.userData.plate.position.x = s.userData.fixed ? 0 : side * (s.userData.w / 2 - 0.02);
  }
}

/** Points that must stay in the picture: the rim of the plinth and the top of the scoreboard. */
export function outline(stadium) {
  const points = [];
  for (let i = 0; i < 48; i++) points.push(at(stadium.radius, i * PI / 24, 0), at(stadium.radius, i * PI / 24, -0.67));
  const b = new THREE.Box3().setFromObject(stadium.board);
  for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) points.push(new THREE.Vector3(x, y, z));
  for (const s of stadium.signs) { const p = s.position, w = s.userData.w; points.push(new THREE.Vector3(p.x - w, p.y + 1.9, p.z), new THREE.Vector3(p.x + w, p.y + 1.9, p.z)); }
  return points;
}

/** Move the camera along its line of sight until the points just fill the frame. */
export function fit(camera, points, { elevation, azimuth = 0, margin = 0.04 }) {
  const e = rad(elevation), z = rad(azimuth), back = new THREE.Vector3(cos(e) * sin(z), sin(e), cos(e) * cos(z)), target = new THREE.Vector3(0, 0, 0), p = new THREE.Vector3();
  let distance = 40;
  for (let i = 0; i < 40; i++) {
    camera.position.copy(target).addScaledVector(back, distance); camera.lookAt(target); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    let l = 9, r = -9, t = -9, b = 9;
    for (const q of points) { p.copy(q).project(camera); l = min(l, p.x); r = max(r, p.x); b = min(b, p.y); t = max(t, p.y); }
    const half = distance * Math.tan(rad(camera.fov / 2)), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion), side = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    target.addScaledVector(up, (t + b) / 2 * half * 0.8).addScaledVector(side, (l + r) / 2 * half * camera.aspect * 0.8);
    distance *= 1 + (max((r - l) / 2, (t - b) / 2) / (1 - margin) - 1) * 0.8;
  }
  return { target, distance };
}

// --- assembly ---------------------------------------------------------------------------------

export function buildStadium(source, { signs: signScale = 1, board: boardScale = 1, busiest = false } = {}) {
  const data = readDays(source), scene = new THREE.Scene(), model = new THREE.Group(), rough = grain(256, 120, 7);
  rough.repeat.set(1.5, 1.5);
  const concrete = new THREE.MeshStandardMaterial({ color: PALETTE.concrete, roughness: 0.88, bumpMap: rough, bumpScale: 0.35 });
  const plinth = new THREE.MeshStandardMaterial({ color: PALETTE.plinth, roughness: 0.55 });
  const brass = new THREE.MeshStandardMaterial({ color: '#cfe9df', roughness: 0.28, metalness: 0.95 });

  const latest = data.days.at(-1).date.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const bowl = terraces(concrete, latest);
  model.add(bowl, seating(data.days, data.step), facade(concrete), pitch());
  const R = outer + 2.05, groove = outer + 1.45;
  model.add(new THREE.Mesh(revolve([[groove - 0.045, 0], [0.001, 0]].reverse(), 0, 2 * PI, 220), plinth));
  model.add(new THREE.Mesh(revolve([[groove - 0.045, 0], [groove - 0.045, -0.06], [groove + 0.045, -0.06], [groove + 0.045, 0]].map(p => p), 0, 2 * PI, 220), brass));
  model.add(new THREE.Mesh(revolve([[groove + 0.045, 0], [R - 0.07, 0], [R, -0.07], [R, -0.62], [R - 0.05, -0.67]], 0, 2 * PI, 220), plinth));
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.17, 48, 32), new THREE.MeshStandardMaterial({ color: '#d9f2e8', roughness: 0.22, metalness: 0.9 }));
  ball.position.copy(at(groove, end, 0.13)); model.add(ball);

  const lacquer = PALETTE.towers.map(color => new THREE.MeshPhysicalMaterial({ color, roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.4 })), inks = new Map();
  const towers = data.days.filter(d => d.count).map(d => {
    const inset = 0.045, mesh = new THREE.Mesh(
      ringBlock(d.r0 + inset, d.r1 - inset, d.a0 + inset / d.r, d.a1 - inset / d.r, d.height), lacquer[d.level]);
    mesh.position.y = d.y; mesh.userData.day = d; model.add(mesh, stencil(d, inks));
    return mesh;
  });
  const signs = monthSigns(data.days, signScale), board = scoreboard({ total: data.total });
  board.scale.setScalar(boardScale);
  board.position.copy(at(outer + 1.05, rad(247), 2.35 + 1.08 * boardScale)); board.rotation.y = rad(11);
  const top = busiest && towers.find(t => t.userData.day.count === data.peak);
  if (top) { // the busiest day carries its own plate
    const d = top.userData.day, post = sign(`${d.count} on ${d.date.toLocaleString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`, 0.34 + 0.56 * signScale, signScale, ['#ffd690', PALETTE.ink]);
    post.position.copy(at(d.r, d.a, d.y + d.height));
    post.position.z -= 0.17; // behind the painted count
    post.userData.fixed = true; signs.push(post);
  }
  model.add(...signs, board);
  model.traverse(o => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = !o.userData.flat; } });
  scene.add(model);

  const pool = canvasTexture(512, 512, (g, w) => { // a pool of light on the studio floor
    const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    for (const [stop, colour] of [[0, '#353b45'], [0.3, '#2c323b'], [0.65, '#20252d'], [1, '#181c23']]) r.addColorStop(stop, colour);
    g.fillStyle = r; g.fillRect(0, 0, w, w);
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(90, 90).rotateX(-PI / 2).translate(0, -0.67, 0), new THREE.MeshLambertMaterial({ map: pool }));
  ground.receiveShadow = true; scene.add(ground);
  scene.background = new THREE.Color('#0a101a');
  return { scene, towers, signs, board, bowl, radius: R, ...data };
}
