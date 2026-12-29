// The stadium, in two shapes.
//   All years: a tier of stands for each year, the latest on top.
//   One year: a bowl whose stands can rise around the viewer.
// In both, a stand is a month, set out like a calendar page as seen from the pitch: Sunday to
// Saturday across, the first week at the top. A day is a few seats, and a day with contributions is
// a tower instead.
// Units are arbitrary. Angles run clockwise seen from above, and z points at the viewer.
import * as THREE from 'three';
import { longDate, shortDate, shortMonth } from './history.js';

const { PI, atan2, cos, floor, hypot, max, min, round, sin, sqrt } = Math;
const rad = degrees => degrees * PI / 180;
const at = (r, a, y = 0) => new THREE.Vector3(r * cos(a), y, r * sin(a));
const mix = (a, b, t) => a + (b - a) * t;

const START = rad(66), SECTOR = rad(338) / 12, END = START + 12 * SECTOR; // the opening is front right
const AISLE = rad(1.6), ACROSS = SECTOR - AISLE; // the gap between months, and what is left for the seats
const INNER = 5.8, BASE = 0.34, SEAT = 0.112; // where the stands begin, their first step, a seat's width
const FULL = 120; // the daily count that is enough for the tallest tower
const YEAR = { deep: 4.2, steps: 28, rise: 0.84, tower: 3.4 };
const TIER = { deep: 1.3, front: 0.16, walk: 0.14, step: 0.22, rise: 0.31, tower: 3 };
export const RISEN = 3.6; // how many times steeper the stands are once they have risen

export const PALETTE = {
  plinth: '#1f2836', concrete: '#8f979f', dark: '#222a35', steel: '#c9d2da', brass: '#cfe9df',
  seats: ['#1f3a69', '#2b4d85'], idle: '#3d4754', turf: ['#23503c', '#2b5e47'], paint: '#dfe9e4', sign: '#e9ece8', ink: '#14213a',
  towers: ['#8a4713', '#cc6f16', '#ee9c2f', '#ffd690'], pale: '#ffe6c2', deep: '#3b2006', led: '#ffc46b', unlit: '#5d6470',
};
const FONT = 'Arial, Helvetica, sans-serif';

// --- where the days are -----------------------------------------------------------------------

/** Give each day its place in a ring of stands `deep` deep that begins at radius `inner`. */
function layOut(days, inner, deep) {
  return days.map(day => {
    const first = new Date(Date.UTC(day.year, day.month, 1)).getUTCDay(), weeks = Math.ceil((first + day.length) / 7), n = first + day.date - 1;
    const row = weeks - 1 - floor(n / 7), wide = ACROSS / 7, a0 = START + day.month * SECTOR + AISLE / 2 + n % 7 * wide;
    return { day, column: n % 7, weeks, climb: row / weeks, a0, a1: a0 + wide, a: a0 + wide / 2, r0: inner + row * deep / weeks, r1: inner + (row + 1) * deep / weeks };
  });
}

/** The reverse: which day is `part` of the way across a month's stand and `climb` of the way up. */
function calendar(spots) {
  const months = Array.from({ length: 12 }, () => []);
  for (const spot of spots) months[spot.day.month].push(spot);
  return (month, climb, part) => {
    const first = months[month][0], n = (first.weeks - 1 - floor(climb * first.weeks)) * 7 + floor(part * 7) - first.column;
    return { day: months[month][n]?.day, nearest: months[month][min(max(n, 0), first.day.length - 1)].day }; // the page has blank corners
  };
}

/** Which month, and how far across its stand, a point on the ring is. */
function along(point) {
  let a = atan2(point.z, point.x); while (a < START) a += 2 * PI;
  const month = min(11, floor((a - START) / SECTOR));
  return { month, part: (a - START - month * SECTOR - AISLE / 2) / ACROSS };
}

// --- geometry helpers -------------------------------------------------------------------------

function geometry(attributes, index) {
  const g = new THREE.BufferGeometry();
  for (const [name, [values, size]] of Object.entries(attributes)) g.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  if (index) g.setIndex(index);
  return g;
}

/** Revolve a profile of [radius, height] points; every segment keeps its own crisp edge. */
function revolve(profile, a0 = 0, a1 = 2 * PI, segments = 180) {
  const position = [], normal = [], uv = [], index = [];
  for (let i = 0; i + 1 < profile.length; i++) {
    const [r0, y0] = profile[i], [r1, y1] = profile[i + 1], long = hypot(r1 - r0, y1 - y0) || 1;
    const nr = (y0 - y1) / long, ny = (r1 - r0) / long, offset = position.length / 3;
    for (let s = 0; s <= segments; s++) {
      const a = mix(a0, a1, s / segments), c = cos(a), z = sin(a);
      position.push(r0 * c, y0, r0 * z, r1 * c, y1, r1 * z);
      normal.push(nr * c, ny, nr * z, nr * c, ny, nr * z);
      uv.push(a * r0, 0, a * r1, long);
      if (s) { const k = offset + s * 2; index.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    }
  }
  return geometry({ position: [position, 3], normal: [normal, 3], uv: [uv, 2] }, index);
}

const stands = (profile, segments = 212) => revolve(profile, START, END, segments);

/** The steps of a stand, as a profile that starts at [r, y]. */
function flight(r, y, deep, rise, steps) {
  const profile = [[r, y]];
  for (let k = 1; k <= steps; k++) profile.push([r + k * deep / steps, y + (k - 1) * rise / steps], [r + k * deep / steps, y + k * rise / steps]);
  return profile;
}

/** Close the open end of a stand: the outline of its profile, standing at angle a. */
function endWall(profile, a, material, lift = 0) {
  const g = new THREE.ShapeGeometry(new THREE.Shape(profile.map(([r, y]) => new THREE.Vector2(r, y)))), { position, uv } = g.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / 2, (position.getY(i) + lift) / 2);
  const wall = new THREE.Mesh(g, material);
  wall.rotation.y = -a;
  return wall;
}

/** One block for each spot, with rounded edges that catch the light. Every block takes SIDES triangles. */
const SIDES = 38;
function blocks(spots, { gap, bevel, bottom = () => 0, top, colour }) {
  const position = [], normal = [], color = [], up = [0, 1, 0], tint = new THREE.Color();
  for (const spot of spots) {
    const y0 = bottom(spot), y1 = top(spot), b = min(bevel, (y1 - y0) / 2);
    // eight points around the block: the corners, each cut off by c
    const around = (inset, c) => {
      const [i, o] = [spot.r0 + inset, spot.r1 - inset], corners = [[i, spot.a0 + inset / i], [i, spot.a1 - inset / i], [o, spot.a1 - inset / o], [o, spot.a0 + inset / o]].map(([r, a]) => [r * cos(a), r * sin(a)]);
      return corners.flatMap((p, k) => [corners[(k + 3) % 4], corners[(k + 1) % 4]].map(q => { const d = c / hypot(q[0] - p[0], q[1] - p[1]); return [mix(p[0], q[0], d), mix(p[1], q[1], d)]; }));
    };
    const wide = around(gap, b), tight = around(gap + b, b * 0.6);
    const facing = [0, 2, 4, 6].map(k => { const [p, q] = [wide[k + 1], wide[(k + 2) % 8]], d = hypot(q[0] - p[0], q[1] - p[1]); return [(p[1] - q[1]) / d, 0, (q[0] - p[0]) / d]; }); // the four flat sides
    const quad = (p, q, low, high, np, nq, n2) => {
      const [a, b1, c, d] = [[p[0][0], low, p[0][1]], [q[0][0], low, q[0][1]], [q[1][0], high, q[1][1]], [p[1][0], high, p[1][1]]];
      position.push(...a, ...b1, ...d, ...b1, ...c, ...d);
      normal.push(...np, ...nq, ...(n2 || np), ...nq, ...(n2 || nq), ...(n2 || np));
    };
    for (let k = 0; k < 8; k++) {
      const j = (k + 1) % 8, before = facing[((k >> 1) + 3) % 4], after = facing[k >> 1], [np, nq] = k % 2 ? [after, after] : [before, after];
      quad([wide[k], wide[k]], [wide[j], wide[j]], y0, y1 - b, np, nq);
      quad([wide[k], tight[k]], [wide[j], tight[j]], y1 - b, y1, np, nq, up);
    }
    for (let k = 1; k < 7; k++) { for (const p of [tight[0], tight[k], tight[k + 1]]) position.push(p[0], y1, p[1]); normal.push(...up, ...up, ...up); }
    if (colour) { tint.set(colour(spot)); for (let k = 0; k < SIDES * 3; k++) color.push(tint.r, tint.g, tint.b); }
  }
  return geometry({ position: [position, 3], normal: [normal, 3], ...(colour && { color: [color, 3] }) });
}

const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function merge(parts) {
  const position = [], normal = [];
  for (const part of parts.map(p => p.toNonIndexed())) { position.push(...part.attributes.position.array); normal.push(...part.attributes.normal.array); }
  return geometry({ position: [position, 3], normal: [normal, 3] });
}

// --- textures ---------------------------------------------------------------------------------

/** Repeatable noise, so two renders of the same day are the same picture. */
function random(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function canvas(width, height, draw) {
  const surface = Object.assign(document.createElement('canvas'), { width, height });
  draw(surface.getContext('2d'), width, height);
  return surface;
}

function texture(width, height, draw, { colour = true, repeat = false } = {}) {
  const t = new THREE.CanvasTexture(canvas(width, height, draw));
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Fine grain for bump maps: cast concrete is never perfectly flat. */
const grain = (size, strength, seed) => texture(size, size, (g, w, h) => {
  const next = random(seed), image = g.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { const v = 128 + (next() - 0.5) * strength; image.data.set([v, v, v, 255], i * 4); }
  g.putImageData(image, 0, 0);
}, { colour: false, repeat: true });

/** Concrete cast against boards, like the real thing. One repeat is two units. */
const boards = () => texture(512, 512, (g, w, h) => {
  const next = random(21);
  g.fillStyle = '#7d858e'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 32) {
    g.fillStyle = `rgba(${next() > 0.5 ? '255,255,255' : '0,0,0'},${0.02 + next() * 0.05})`; g.fillRect(0, y, w, 32);
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, y, w, 1.8);
  }
}, { repeat: true });

/** Words written in lamps: `write` draws them small, and every pixel becomes a lamp. */
function lamps(cols, lines, dot, write) {
  const small = canvas(cols, lines, g => { g.fillStyle = '#000'; g.fillRect(0, 0, cols, lines); g.fillStyle = '#fff'; write(g); });
  const lit = small.getContext('2d').getImageData(0, 0, cols, lines).data;
  const t = texture(cols * dot, lines * dot, (g, w, h) => {
    g.fillStyle = '#07090c'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < lines; y++) for (let x = 0; x < cols; x++) {
      const v = lit[(y * cols + x) * 4] / 255;
      g.fillStyle = v > 0.12 ? PALETTE.led : '#12151a'; g.globalAlpha = v > 0.12 ? 0.25 + 0.75 * v : 1;
      g.beginPath(); g.arc((x + 0.5) * dot, (y + 0.5) * dot, dot * 0.42, 0, 2 * PI); g.fill();
    }
  });
  return new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: t, emissiveIntensity: 1.5, roughness: 0.35 });
}

// --- the parts both stadiums share ------------------------------------------------------------

let shared;
/** Materials are made once, so changing from one stadium to the other is quick. */
function materials() {
  if (shared) return shared;
  const rough = grain(256, 120, 7), standard = options => new THREE.MeshStandardMaterial(options);
  rough.repeat.set(1.5, 1.5);
  return shared = {
    concrete: standard({ color: PALETTE.concrete, roughness: 0.88, bumpMap: rough, bumpScale: 0.35 }),
    boards: standard({ map: boards(), roughness: 0.9, side: THREE.DoubleSide }),
    plinth: standard({ color: PALETTE.plinth, roughness: 0.55 }),
    brass: standard({ color: PALETTE.brass, roughness: 0.28, metalness: 0.95 }),
    ball: standard({ color: '#d9f2e8', roughness: 0.22, metalness: 0.9 }),
    frame: standard({ color: PALETTE.dark, roughness: 0.5, metalness: 0.4 }),
    steel: standard({ color: PALETTE.steel, roughness: 0.35, metalness: 0.7 }),
    seat: standard({ roughness: 0.62 }),
    tower: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.4 }),
  };
}

/** Rows of seats that run through each month, without the days that carry a tower. Days still to come, or before joining, are grey. */
function seating(dayAt, { inner, y = 0, deep, rise, steps, light = false }, next = random(11)) {
  const spots = [];
  for (let month = 0; month < 12; month++) for (let s = 0; s < steps; s++) {
    const r = inner + (s + 0.55) * deep / steps, n = floor(ACROSS * r / SEAT);
    for (let i = 0; i < n; i++) {
      const part = (i + 0.5) / n, { day, nearest } = dayAt(month, (s + 0.5) / steps, part);
      if (!day?.count) spots.push([r, START + month * SECTOR + AISLE / 2 + ACROSS * part, y + s * rise / steps, nearest.state === 'open' ? PALETTE.seats[month % 2] : PALETTE.idle]);
    }
  }
  const pan = box(0.094, 0.016, 0.07, 0, 0.045, 0), back = box(0.094, 0.08, 0.014, 0, 0.085, 0.036).applyMatrix4(new THREE.Matrix4().makeRotationX(0.12));
  const mesh = new THREE.InstancedMesh(merge(light ? [pan, back] : [pan, back, box(0.02, 0.045, 0.05, 0, 0.022, 0)]), materials().seat, spots.length);
  const place = new THREE.Object3D(), colour = new THREE.Color();
  spots.forEach(([r, a, height, shade], i) => {
    place.position.copy(at(r, a, height)); place.rotation.set(0, PI / 2 - a, 0); place.updateMatrix(); mesh.setMatrixAt(i, place.matrix);
    mesh.setColorAt(i, colour.set(shade).offsetHSL((next() - 0.5) * 0.012, (next() - 0.5) * 0.08, (next() - 0.5) * 0.045));
  });
  mesh.userData.heights = spots.map(s => s[2]);
  mesh.frustumCulled = false;
  return mesh;
}

/** Everything the stands rest on: the plinth, and a steel ring whose ball marks how far the year has come. */
function plinth(outer, progress) {
  const { plinth: dark, brass, ball } = materials(), group = new THREE.Group(), edge = outer + 2.05, groove = outer + 1.45, w = 0.045;
  group.add(
    new THREE.Mesh(revolve([[0.001, 0], [groove - w, 0]], 0, 2 * PI, 220), dark),
    new THREE.Mesh(revolve([[groove - w, 0], [groove - w, -0.06], [groove + w, -0.06], [groove + w, 0]], 0, 2 * PI, 220), brass),
    new THREE.Mesh(revolve([[groove + w, 0], [edge - 0.07, 0], [edge, -0.07], [edge, -0.62], [edge - 0.05, -0.67]], 0, 2 * PI, 220), dark),
  );
  const marker = new THREE.Mesh(new THREE.SphereGeometry(0.17, 48, 32), ball);
  marker.position.copy(at(groove, START + progress * 12 * SECTOR, 0.13));
  group.add(marker);
  return group;
}

/** Fins around the outside, made one unit tall so they can be stretched. */
function fins(outer) {
  const count = 106, mesh = new THREE.InstancedMesh(box(0.07, 1, 0.2, 0, 0.5, 0), materials().concrete, count + 1), place = new THREE.Object3D();
  for (let i = 0; i <= count; i++) {
    const a = mix(START, END, i / count);
    place.position.copy(at(outer + 0.2, a)); place.rotation.y = PI / 2 - a; place.updateMatrix(); mesh.setMatrixAt(i, place.matrix);
  }
  mesh.frustumCulled = false;
  return mesh;
}

/** The total, written in lamps on a board that stands behind the stands. */
function scoreboard(total, period, legs = 2.6) {
  const group = new THREE.Group(), w = 4.9, h = 1.72, { frame } = materials(), words = total.toLocaleString('en-US');
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), lamps(196, 69, 11, g => {
    g.font = `700 ${words.length > 4 ? 40 : 54}px ${FONT}`; g.fillText(words, 8, 54);
    const x = 8 + g.measureText(words).width + 9;
    g.font = `700 15px ${FONT}`;
    ['open-source', total === 1 ? 'contribution' : 'contributions', period].forEach((line, i) => g.fillText(line, x, 22 + i * 18, 196 - x - 5));
  }));
  face.position.z = 0.111;
  group.add(new THREE.Mesh(box(w + 0.16, h + 0.16, 0.2), frame), face);
  for (const x of [-1.6, 1.6]) for (const [thick, z] of [[0.12, -0.06], [0.07, -0.6]]) group.add(new THREE.Mesh(box(thick, legs, thick, x, 0.1 - (h + legs) / 2, z), frame));
  return group;
}

/** A small enamel plate on a post. The plate turns to the viewer; see faceViewer. */
function sign(words, tall, scale, { colours = [PALETTE.sign, PALETTE.ink], post = tall, fixed = false } = {}) {
  const h = 0.56 * scale, px = 150, font = `700 108px ${FONT}`, ruler = document.createElement('canvas').getContext('2d');
  ruler.font = font;
  const w = h * (ruler.measureText(words).width + 74) / px, group = new THREE.Group(), plate = new THREE.Group();
  const map = texture(round(px * w / h), px, (g, W, H) => {
    g.fillStyle = colours[0]; g.fillRect(0, 0, W, H);
    g.fillStyle = colours[1]; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(words, W / 2, H / 2 + 7);
  });
  const enamel = new THREE.MeshStandardMaterial({ map, roughness: 0.5, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.22 }), edge = new THREE.MeshStandardMaterial({ color: colours[0], roughness: 0.6 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), [edge, edge, edge, edge, enamel, enamel]);
  plate.add(board);
  plate.position.y = tall - h / 2;
  group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.022 * scale, 0.026 * scale, post, 12).translate(0, tall - post / 2, -0.03), materials().steel), plate);
  group.userData = { plate, board, w, tall, fixed };
  return group;
}

/** A sign for each month, outside the rim: high enough to clear the stands behind, low in front of them. */
function monthSigns(outer, top, scale, post) {
  return Array.from({ length: 12 }, (_, month) => {
    const a = START + (month + 0.5) * SECTOR, high = top + 0.57, tall = mix(high, 1.35, max(0, sin(a))) * (1 + (scale - 1) * 0.45);
    const s = sign(shortMonth(month), tall, scale, { post: tall + post });
    s.position.copy(at(outer + 0.9, a)); s.userData.board.userData.month = month;
    return s;
  });
}

/** The plate on the busiest day. */
function busiest(spots, height, scale, floorOf) {
  const spot = spots.filter(s => s.day.count).sort((a, b) => b.day.count - a.day.count)[0];
  if (!spot) return [];
  const post = sign(`${spot.day.count.toLocaleString('en-US')} on ${shortDate(spot.day.key)}`, 0.34 + 0.56 * scale, scale, { colours: ['#ffd690', PALETTE.ink], fixed: true });
  post.position.copy(at((spot.r0 + spot.r1) / 2, spot.a, floorOf(spot) + height(spot)));
  return [post];
}

/** Words cast into the end wall that faces the viewer. */
function lettering(words, outer, size) {
  const px = 128, g = canvas(1, 1, () => {}).getContext('2d'), font = `700 ${px}px ${FONT}`;
  g.font = font;
  const w = g.measureText(words).width / px * size + 0.1, h = size * 1.3;
  const map = texture(round(w / size * px), round(h / size * px), (c, W, H) => { c.fillStyle = '#f1f3ef'; c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(words, W / 2, H / 2); });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(outer - w / 2 - 0.2, 0.22 + h / 2, 0.006), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.9 }));
  mesh.rotation.y = -END; mesh.userData.flat = true;
  return mesh;
}

/** Numbers painted on the towers. `place` says where each goes, or nothing where it does not fit. */
function painted(items, place) {
  const inks = [...new Set(items.map(i => i.words + i.ink))], cols = 8, cw = 160, ch = 100, lines = max(1, Math.ceil(inks.length / cols));
  const map = texture(cols * cw, lines * ch, g => {
    g.font = `700 92px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const { words, ink } of items) { const k = inks.indexOf(words + ink); g.clearRect((k % cols) * cw, floor(k / cols) * ch, cw, ch); g.fillStyle = ink; g.fillText(words, (k % cols + 0.5) * cw, (floor(k / cols) + 0.5) * ch + 6, cw - 6); }
  });
  const position = [], normal = [], uv = [];
  for (const item of items) {
    const spot = place(item);
    if (!spot) continue;
    const { centre, right, up, high } = spot, k = inks.indexOf(item.words + item.ink), u = (k % cols) / cols, v = 1 - (floor(k / cols) + 1) / lines, n = right.clone().cross(up);
    for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      const p = centre.clone().addScaledVector(right, (x - 0.5) * high * cw / ch).addScaledVector(up, (y - 0.5) * high);
      position.push(p.x, p.y, p.z); normal.push(n.x, n.y, n.z); uv.push(u + x / cols, v + y / lines);
    }
  }
  const paint = new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  const mesh = new THREE.Mesh(geometry({ position: [position, 3], normal: [normal, 3], uv: [uv, 2] }), paint);
  mesh.userData.flat = true;
  return mesh;
}

const digits = words => 0.3 + 0.56 * words.length; // how wide a number is for its height
/** A mast of floodlights leaning over the stands, with a soft glow around it. */
function floodlight() {
  const { steel, frame } = materials(), group = new THREE.Group(), head = new THREE.Group(), tall = 6.4;
  const lamp = new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff3dc', emissiveIntensity: 7 });
  head.add(new THREE.Mesh(box(1.5, 1.06, 0.1), frame));
  for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.095, 20), lamp);
    disc.position.set((x - 2.5) * 0.235, (y - 1.5) * 0.245, 0.056); head.add(disc);
  }
  const halo = texture(256, 256, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    for (let i = 0; i <= 24; i++) { const d = i / 24; r.addColorStop(d, `rgba(255,240,214,${0.42 * Math.exp(-(d * d) / 0.03) + 0.15 * (1 - d) ** 3})`); }
    g.fillStyle = r; g.fillRect(0, 0, w, w);
  });
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.scale.setScalar(5.5); glow.position.z = 0.4; head.add(glow);
  head.position.set(0, tall, 0.25); head.rotation.x = 0.42;
  group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.11, tall + 7, 16).translate(0, (tall - 7) / 2, 0), steel), head);
  return group;
}

const colourOf = spot => PALETTE.towers[spot.day.level];

/** Shadows fall on and from everything but paint, and nothing needs its matrix worked out twice. */
function finish(model) {
  model.traverse(o => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = !o.userData.flat; } });
  return model;
}

// --- the pitch and the studio floor, which stay while the stands around them change ----------------

export function buildGround() {
  const group = new THREE.Group(), R = INNER - 0.3, flat = (inner, outer, y, material, squeeze) => {
    const g = new THREE.RingGeometry(inner, outer, 160, 1).rotateX(-PI / 2), { position, uv } = g.attributes;
    if (squeeze) for (let i = 0; i < position.count; i++) { // an ellipse of even width: push each edge out from the middle line
      const a = atan2(position.getZ(i), position.getX(i)), off = hypot(position.getX(i), position.getZ(i)) - 1, [w, h, turn] = squeeze;
      const nx = h * cos(a), nz = w * sin(a), n = hypot(nx, nz), x = w * cos(a) + nx / n * off, z = h * sin(a) + nz / n * off;
      position.setXYZ(i, x * cos(turn) - z * sin(turn), 0, x * sin(turn) + z * cos(turn));
    }
    for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) * 1.7, position.getZ(i) * 1.7);
    const mesh = new THREE.Mesh(g.translate(0, y, 0), material);
    mesh.receiveShadow = true; group.add(mesh);
  };
  const blades = texture(512, 512, (g, w) => { // mown grass, light and dark blades
    const next = random(5); g.fillStyle = '#e9e9e9'; g.fillRect(0, 0, w, w);
    for (let i = 0; i < 26000; i++) { const v = floor(150 + next() * 105); g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(next() * w, next() * w, 2, 4 + next() * 6); }
  }, { repeat: true }), bump = grain(256, 200, 3);
  const turf = PALETTE.turf.map(color => new THREE.MeshStandardMaterial({ color, map: blades, roughness: 0.95, bumpMap: bump, bumpScale: 0.6 }));
  for (let i = 0; i < 10; i++) flat(i ? R * i / 10 : 0, R * (i + 1) / 10, 0.05, turf[i % 2]); // mown in rings
  const paint = new THREE.MeshStandardMaterial({ color: PALETTE.paint, map: blades, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -3 }), w = 0.025;
  for (const r of [1.05, 2.75, R - 0.35]) flat(r - w, r + w, 0.052, paint);
  flat(1 - w, 1 + w, 0.0525, paint, [4.25, 1.75, rad(-28)]); // the banner's orbit, with its body on it
  flat(0, 0.1, 0.053, paint);
  const x = 4.25 * cos(2.45), z = 1.75 * sin(2.45), body = new THREE.Mesh(new THREE.CircleGeometry(0.13, 40).rotateX(-PI / 2), paint);
  body.position.set(x * cos(rad(-28)) - z * sin(rad(-28)), 0.053, x * sin(rad(-28)) + z * cos(rad(-28))); body.receiveShadow = true; group.add(body);

  const pool = texture(512, 512, (g, s) => { // a pool of light on the studio floor
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    for (const [stop, colour] of [[0, '#353b45'], [0.12, '#2c323b'], [0.26, '#20252d'], [0.4, '#181c23'], [1, '#12161d']]) r.addColorStop(stop, colour);
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
  const floorPlane = new THREE.Mesh(new THREE.PlaneGeometry(225, 225).rotateX(-PI / 2).translate(0, -0.67, 0), new THREE.MeshLambertMaterial({ map: pool }));
  floorPlane.receiveShadow = true; group.add(floorPlane);
  return group;
}

/** How much of a year has passed, from 0 to 1. */
const passed = ({ today }, year) => +today.slice(0, 4) > year ? 1 : (+today.slice(5, 7) - 1 + +today.slice(8) / new Date(Date.UTC(year, +today.slice(5, 7), 0)).getUTCDate()) / 12;

// --- All years --------------------------------------------------------------------------------

export function buildAll(history, { signs: signScale = 1, board: boardScale = 1, plate = false } = {}) {
  const { concrete, boards: planks, tower } = materials(), model = new THREE.Group(), n = history.years.length;
  const fit = min(1, 5.5 / n), deep = TIER.deep * fit, spacing = (TIER.deep + TIER.front + TIER.walk) * fit, steps = max(4, round(deep / 0.13));
  const rise = TIER.rise * fit, step = TIER.step * fit, height = spot => TIER.tower * sqrt(spot.day.count / max(history.peak, FULL));

  // one profile carries every tier, from the pitch to the rim
  const profile = [[INNER - 0.16, 0]], tiers = [];
  let y = BASE;
  history.years.forEach((entry, i) => {
    const inner = INNER + i * spacing, wall = inner - 0.16;
    profile.push([wall, y + 0.07], [wall + 0.06, y + 0.07], [wall + 0.06, y], ...flight(inner, y, deep, rise, steps));
    const spots = layOut(entry.days, inner, deep);
    tiers.push({ ...entry, inner, wall, y, spots });
    y += rise;
    if (i < n - 1) { profile.push([wall + spacing, y]); y += step; }
  });
  const top = y, outer = tiers.at(-1).inner + deep;
  profile.push([outer + 0.12, top], [outer + 0.12, top + 0.2], [outer + 0.3, top + 0.2], [outer + 0.3, top - 0.02], [outer + 0.1, top - 0.02], [outer + 0.1, 0]);
  const bowl = new THREE.Mesh(stands(profile), concrete), outside = fins(outer);
  outside.scale.y = top - 0.1;
  for (const t of tiers.slice(1)) model.add(new THREE.Mesh(stands([[outer + 0.1, t.y - 0.14], [outer + 0.33, t.y - 0.14], [outer + 0.33, t.y - 0.22], [outer + 0.1, t.y - 0.22]]), concrete)); // concourses
  model.add(bowl, outside, ...[START, END].map(a => endWall(profile, a, planks)), lettering(longDate(history.today), outer, 0.46 + 0.1 * (top - 1)));
  const next = random(11);
  for (const t of tiers) model.add(seating(calendar(t.spots), { inner: t.inner, y: t.y, deep, rise, steps, light: true }, next));

  // every tower in one mesh, so that a full history stays quick to draw
  const active = tiers.flatMap(t => t.spots.filter(s => s.day.count).map(s => Object.assign(s, { floor: t.y + s.climb * rise })));
  const shape = spots => blocks(spots, { gap: 0.022 * fit, bevel: 0.02 * fit, bottom: s => s.floor - 0.1, top: s => s.floor + height(s), colour: colourOf });
  const skyline = new THREE.Mesh(shape(active), tower);
  if (active.length) model.add(skyline);

  // each year has its name on the front of its tier, and on a plate across the pitch from the viewer
  const plateScale = min(signScale, 2 * (spacing * 0.59 + (rise + step) * 0.81));
  const names = tiers.map((t, i) => {
    const low = i ? t.y - step + 0.02 : 0.12, tall = t.y + 0.055 - low;
    const map = texture(2048, 64, (g, w, h) => {
      g.fillStyle = '#07090c'; g.fillRect(0, 0, w, h);
      g.fillStyle = t.total ? PALETTE.led : PALETTE.unlit; g.font = `700 50px ${FONT}`; g.textBaseline = 'middle';
      for (let x = 60; x < w; x += w / 4) g.fillText(t.year, x, h / 2 + 4);
    }, { repeat: true });
    map.repeat.set(1 / (32 * tall), 1 / tall);
    model.add(new THREE.Mesh(stands([[t.wall - 0.006, low], [t.wall - 0.006, low + tall]]), new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: map, emissiveIntensity: 1.2, roughness: 0.4 })));
    const s = sign(String(t.year), 0.2 + 0.5 * plateScale, plateScale * 0.86, { fixed: true });
    s.position.copy(at(t.wall + 0.03, START + 7 * SECTOR, t.y + 0.07)); s.userData.board.userData.year = t.year;
    return s;
  });
  const signs = [...monthSigns(outer, top, signScale, 0), ...names, ...(plate ? busiest(active, height, signScale, s => s.floor) : [])];
  const score = scoreboard(history.total, `since ${history.since.slice(0, 4)}`, top + 1.5);
  score.scale.setScalar(boardScale); score.rotation.y = rad(24);
  score.position.copy(at(outer + 1.05, START + 6 * SECTOR, 0));
  score.userData.y = max(top + 1.3, ...signs.slice(0, 12).map(s => s.userData.tall)) + 0.95 * boardScale; // clear of the signs
  model.add(plinth(outer, passed(history, tiers.at(-1).year)), ...signs, score);

  const spotOf = new Map(active.map(s => [s.day, s]));
  return {
    model: finish(model), signs, board: score, radius: outer + 2.05, risen: 0,
    days: active.map(s => s.day), // the days with a tower, oldest first
    solids: [skyline, bowl, ...names.map(s => s.userData.board)], // what the pointer can hit; find says what is there
    top: day => { const s = spotOf.get(day); return at((s.r0 + s.r1) / 2, s.a, s.floor + height(s)); },
    shape: day => new THREE.Mesh(shape([spotOf.get(day)])),
    find(hit) {
      if (hit.object.userData.year) return { year: hit.object.userData.year };
      if (hit.object === skyline) { const { day } = active[floor(hit.faceIndex / SIDES)]; return { day, year: day.year, month: day.month }; }
      const r = hypot(hit.point.x, hit.point.z) + 1e-3, tier = tiers.findLast(t => r >= t.wall);
      return tier && r < outer + 0.05 ? { year: tier.year, month: along(hit.point).month } : null;
    },
  };
}

// --- One year ---------------------------------------------------------------------------------

export function buildYear(history, year, { signs: signScale = 1, board: boardScale = 1 } = {}) {
  const { concrete, boards: planks, tower } = materials(), model = new THREE.Group(), entry = history.years.find(y => y.year === year);
  const { deep, steps, rise } = YEAR, outer = INNER + deep, top = BASE + rise, height = spot => YEAR.tower * sqrt(spot.day.count / max(history.peak, FULL));
  const spots = layOut(entry.days, INNER, deep), dayAt = calendar(spots), active = spots.filter(s => s.day.count);

  // the parts that rise do it by stretching or moving; see pose
  const front = [[INNER - 0.16, 0], [INNER - 0.16, BASE + 0.1], [INNER - 0.08, BASE + 0.1], [INNER - 0.08, BASE]];
  const raked = flight(INNER, 0, deep, rise, steps), rim = [[outer, 0], [outer + 0.12, 0], [outer + 0.12, 0.2], [outer + 0.3, 0.2], [outer + 0.3, -0.02], [outer + 0.1, -0.02]];
  const rake = new THREE.Group(), crown = new THREE.Group(), outside = new THREE.Group(), bowl = new THREE.Mesh(stands(raked), concrete);
  rake.position.y = BASE;
  rake.add(bowl, ...[START, END].map(a => endWall([...raked, [outer + 0.1, rise], [outer + 0.1, 0]], a, planks, BASE)));
  crown.add(new THREE.Mesh(stands(rim), concrete), ...[START, END].map(a => endWall(rim, a, planks)));
  outside.add(fins(outer), new THREE.Mesh(stands([[outer + 0.1, 1], [outer + 0.1, 0]]), concrete));
  model.add(rake, crown, outside, new THREE.Mesh(stands([...front, [INNER, BASE]]), concrete), new THREE.Mesh(stands([[outer + 0.1, 0.09], [outer + 0.36, 0.09], [outer + 0.36, 0]]), concrete));
  model.add(...[START, END].map(a => endWall([...front, [outer + 0.1, BASE], [outer + 0.1, 0]], a, planks)), lettering(year === +history.today.slice(0, 4) ? longDate(history.today) : String(year), outer, 0.42));
  const seats = seating(dayAt, { inner: INNER, deep, rise, steps });
  model.add(seats);

  // towers, one mesh for each height they stand at, on concrete feet that show the date once the stands have risen
  const shape = list => blocks(list, { gap: 0.04, bevel: 0.03, top: height, colour: colourOf }), foot = 1.1;
  const lifts = [...new Set(active.map(s => s.climb))].map(climb => {
    const group = new THREE.Group(), list = active.filter(s => s.climb === climb), { weeks } = list[0];
    const ink = s => s.day.level > 1 ? PALETTE.deep : PALETTE.pale, face = (s, y, high) => ({ centre: at(s.r0 + 0.04 - 0.004, s.a, y), right: at(1, s.a + PI / 2), up: new THREE.Vector3(0, 1, 0), high });
    const room = s => s.r0 * (s.a1 - s.a0) - 0.16, sized = (words, wide, most) => min(most, wide / digits(words) * 1.15);
    group.add(
      new THREE.Mesh(shape(list), tower), new THREE.Mesh(blocks(list, { gap: 0.045, bevel: 0.01, bottom: () => -foot, top: () => 0.002 }), concrete),
      painted(list.map(s => ({ s, words: s.day.count.toLocaleString('en-US'), ink: ink(s) })), ({ s, words }) => ({ centre: at((s.r0 + s.r1) / 2, s.a, height(s) + 0.004), right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 0, -1), high: sized(words, room(s) - 0.04, 0.34) })),
      painted(list.map(s => ({ s, words: s.day.count.toLocaleString('en-US'), ink: ink(s) })), ({ s, words }) => { const high = min(sized(words, room(s), 0.36), height(s) - 0.05); return high > 0.08 && face(s, height(s) - 0.05 - high / 2, high); }),
      painted(list.map(s => ({ s, words: String(s.day.date), ink: '#e8ebe6' })), ({ s, words }) => { const high = sized(words, room(s), 0.27); return face(s, -0.12 - high / 2, high); }),
    );
    group.children[0].userData.list = list;
    return Object.assign(group, { climb, weeks });
  });
  if (lifts.length) model.add(...lifts);
  const liftOf = spot => lifts.find(g => g.climb === spot.climb), spotOf = new Map(spots.map(s => [s.day, s]));

  // the front wall is a ring of lamps: each month with its total
  const wide = SECTOR - AISLE, cols = 138, lines = 20;
  const ring = lamps(cols, lines * 12, 5, g => {
    entry.months.forEach((count, month) => {
      const y = month * lines + 16, open = count > 0;
      g.fillStyle = open ? '#fff' : '#555'; g.font = `700 16px ${FONT}`; g.fillText(shortMonth(month).toUpperCase(), 4, y);
      if (open) { g.textAlign = 'right'; g.fillText(count.toLocaleString('en-US'), cols - 4, y); g.textAlign = 'left'; }
    });
  });
  const months = entry.months.map((_, month) => {
    const a = START + month * SECTOR + AISLE / 2, r = INNER - 0.168, g = revolve([[r, 0.03], [r, 0.42]], a, a + wide, 24), { uv } = g.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (floor(i / 2) / 24), 1 - (month + 1 - i % 2) / 12);
    const mesh = new THREE.Mesh(g, ring);
    mesh.userData.month = month;
    return mesh;
  });
  model.add(...months);

  const signs = monthSigns(outer, top, signScale, 6), score = scoreboard(entry.total, `in ${year}`, 8);
  score.position.copy(at(outer + 0.9, START + (entry.focus + 0.5) * SECTOR + rad(25))); score.rotation.y = atan2(-score.position.x, -score.position.z); // beside the month that matters; for December that is in the opening
  const masts = [1.5, 4.5, 7.5, 10.5].map(month => {
    const mast = floodlight();
    mast.position.copy(at(outer + 1.75, START + month * SECTOR)); mast.rotation.y = atan2(-mast.position.x, -mast.position.z);
    return mast;
  });
  model.add(plinth(outer, passed(history, year)), ...signs, score, ...masts);

  const it = {
    model: finish(model), signs, board: score, radius: outer + 2.05, risen: 0,
    days: active.map(s => s.day),
    solids: [...lifts.map(g => g.children[0]), bowl, ...months, ...signs.map(s => s.userData.board)],
    /** Set how far the stands have risen (0 flat, 1 all round the viewer) and how far the towers are up. */
    pose(risen, up = 1) {
      const k = mix(1, RISEN, risen), high = rise * k, tallest = max(0.4, ...active.map(height)) + 0.5;
      it.risen = risen;
      rake.scale.y = k; crown.position.y = BASE + high; outside.scale.y = BASE + high - 0.02;
      for (const g of lifts) { g.position.y = BASE + (g.climb + risen / g.weeks) * high - (1 - up) * tallest; g.visible = up > 0; }
      const { array } = seats.instanceMatrix, { heights } = seats.userData;
      for (let i = 0; i < heights.length; i++) array[i * 16 + 13] = BASE + heights[i] * k;
      seats.instanceMatrix.needsUpdate = true;
      for (const s of signs) s.position.y = risen * (BASE + high + 0.34 + 0.56 * signScale - s.userData.tall); // clear of the rim
      score.scale.setScalar(mix(boardScale, 1, risen)); score.userData.y = BASE + high + mix(1.3 + 0.95 * boardScale, 1.3, risen);
      for (const mast of masts) { mast.position.y = mix(-9, 0, risen); mast.visible = risen > 0.02; }
      model.updateMatrixWorld(true);
    },
    top: day => { const s = spotOf.get(day); return at((s.r0 + s.r1) / 2, s.a, day.count ? liftOf(s).position.y + height(s) : BASE + (s.climb + 0.5 / s.weeks) * rise * rake.scale.y); },
    shape(day) { const s = spotOf.get(day), mesh = new THREE.Mesh(shape([s])); mesh.position.y = liftOf(s).position.y; return mesh; },
    find(hit) {
      if (hit.object.userData.list) { const { day } = hit.object.userData.list[floor(hit.faceIndex / SIDES)]; return { day, year, month: day.month }; }
      if ('month' in hit.object.userData) return { year, month: hit.object.userData.month };
      const { month, part } = along(hit.point), climb = (hypot(hit.point.x, hit.point.z) + 1e-3 - INNER) / deep;
      return part >= 0 && part < 1 && climb >= 0 && climb < 1 ? { day: dayAt(month, climb, part).day, year, month } : null;
    },
  };
  it.pose(0);
  return it;
}

// --- looking at it ----------------------------------------------------------------------------

/** The direction of a month's stand from the middle of the pitch, as a camera angle. */
export const bearing = month => { const a = START + (month + 0.5) * SECTOR; return atan2(cos(a), sin(a)); };

/** How high a camera this far from the middle must be to stay clear of the stands and their towers. */
export function clearance(r, risen) {
  const over = max(0, min(1, (r - INNER + 0.4) / 0.8, (INNER + YEAR.deep + 2.5 - r) / 1.5)), up = max(0, min(1, (r - INNER) / YEAR.deep));
  return mix(0.5, BASE + up * YEAR.rise * mix(1, RISEN, risen) + 1.7, over);
}

/** Turn the signs to the viewer. Far away they hang parallel, on the side away from the stands. The scoreboard ducks when it would stand in the way. */
export function faceViewer(stadium, camera) {
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), near = stadium.risen;
  for (const s of stadium.signs) {
    s.rotation.y = atan2(camera.position.x - s.position.x * near, camera.position.z - s.position.z * near);
    const side = max(-1, min(1, s.position.dot(right) / 3.5)) * (1 - near);
    s.userData.plate.position.x = s.userData.fixed ? 0 : side * (s.userData.w / 2 - 0.02);
  }
  const { board } = stadium, { x, z } = board.position, { x: cx, z: cz } = camera.position;
  board.position.y = board.userData.y - 12 * min(1, max(0, ((x * cx + z * cz) / hypot(x, z) / hypot(cx, cz) - 0.35) / 0.3));
}

/** Points that must stay in the picture: the rim of the plinth, the signs and the top of the scoreboard. */
export function outline(stadium) {
  stadium.board.position.y = stadium.board.userData.y;
  const points = [], b = new THREE.Box3().setFromObject(stadium.board);
  for (let i = 0; i < 48; i++) points.push(at(stadium.radius, i * PI / 24, 0), at(stadium.radius, i * PI / 24, -0.67));
  for (const x of [b.min.x, b.max.x]) for (const z of [b.min.z, b.max.z]) points.push(new THREE.Vector3(x, b.max.y, z));
  for (const { position: p, userData: { w, tall } } of stadium.signs) for (const [x, z] of [[w, 0], [-w, 0], [0, w], [0, -w]]) points.push(new THREE.Vector3(p.x + x, p.y + tall, p.z + z));
  return points;
}

/** Move the camera along its line of sight until the points just fill the frame, or the part of it given by `room`. */
export function frame(camera, points, { elevation, azimuth = 0, margin = 0.04, room: [across, down] = [1, 1] }) {
  const back = new THREE.Vector3(cos(elevation) * sin(azimuth), sin(elevation), cos(elevation) * cos(azimuth)), target = new THREE.Vector3(), p = new THREE.Vector3();
  let distance = 40;
  for (let i = 0; i < 40; i++) {
    camera.position.copy(target).addScaledVector(back, distance); camera.lookAt(target); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    let l = 9, r = -9, t = -9, b = 9;
    for (const q of points) { p.copy(q).project(camera); l = min(l, p.x); r = max(r, p.x); b = min(b, p.y); t = max(t, p.y); }
    const half = distance * Math.tan(rad(camera.fov / 2)), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion), side = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    target.addScaledVector(up, (t + b) / 2 * half * 0.8).addScaledVector(side, (l + r) / 2 * half * camera.aspect * 0.8);
    distance *= 1 + (max((r - l) / 2 / across, (t - b) / 2 / down) / (1 - margin) - 1) * 0.8;
  }
  return { target, distance };
}
