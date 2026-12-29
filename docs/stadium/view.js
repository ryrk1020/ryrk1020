// Two ways to see the stadium: photographs for the README, and a page to look around in.
import * as THREE from 'three';
import { OrbitControls } from './three/OrbitControls.js';
import { contributions, fullDate, monthName } from './history.js';
import { bearing, buildAll, buildGround, buildYear, clearance, faceViewer, frame, outline } from './model.js';
import { Studio } from './studio.js';

const { PI, acos, atan, cos, exp, hypot, log, max, min, round, sin, sqrt } = Math;
const rad = degrees => degrees * PI / 180, mix = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const smooth = (t, a = 0, b = 1) => { t = clamp((t - a) / (b - a)); return t * t * (3 - 2 * t); };

const EXPOSURES = 56; // renders averaged into one finished picture
const OUTSIDE = { lens: 23, azimuth: rad(20), sun: rad(62.8) }; // the sun comes from this far to the viewer's left
const INSIDE = { lens: 44, sun: rad(38), distance: 5.1, polar: rad(87), target: new THREE.Vector3(0, 2.35, 0) };

/** Stand on the far side of the pitch from a month and look at it. */
const facing = month => ({ ...INSIDE, target: INSIDE.target.clone(), azimuth: bearing(month) + PI, risen: 1, up: 1 });

/** Put the camera `distance` from the target, at an angle from straight up and one around it. */
function aim(camera, { target, distance, polar, azimuth, lens }) {
  camera.position.set(sin(polar) * sin(azimuth), cos(polar), sin(polar) * cos(azimuth)).multiplyScalar(distance).add(target);
  camera.rotation.set(polar - PI / 2, azimuth, 0, 'YXZ');
  camera.fov = lens; camera.near = clamp(distance / 20, 0.1, 3); camera.far = 500;
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
}

// --- photographs for the README ---------------------------------------------------------------

const SHOTS = {
  '': { width: 846, height: 480, ratio: 1.8, all: { signs: 1.3, board: 1.2, elevation: rad(34) }, inside: { lens: 44 }, beside: 0 },
  '-phone': { width: 343, height: 286, ratio: 2.5, all: { signs: 2, board: 1.75, elevation: rad(37) }, inside: { lens: 33 }, beside: rad(11) }, // to the right, where December has the scoreboard
};

/** Photograph all years, or one year from inside, for wide and small screens. */
export async function photograph(history, subject, send) {
  for (const [suffix, shot] of Object.entries(SHOTS)) {
    const camera = new THREE.PerspectiveCamera(OUTSIDE.lens, shot.width / shot.height, 3, 500), canvas = document.createElement('canvas'), studio = new Studio(canvas, camera);
    let stadium, azimuth = OUTSIDE.azimuth, sun = OUTSIDE.sun;
    if (subject === 'all-years') {
      stadium = buildAll(history, { ...shot.all, plate: true });
      stadium.model.updateMatrixWorld(true);
      frame(camera, outline(stadium), { ...shot.all, azimuth });
    } else {
      stadium = buildYear(history, +subject);
      stadium.pose(1);
      const view = { ...facing(history.years.find(y => y.year === +subject).focus), ...shot.inside };
      azimuth = view.azimuth -= shot.beside; sun = INSIDE.sun; aim(camera, view);
    }
    faceViewer(stadium, camera);
    studio.scene.add(buildGround());
    studio.show(stadium.model, stadium.radius); studio.light(azimuth - sun);
    studio.resize(shot.width, shot.height, shot.ratio);
    for (let i = 0; i < EXPOSURES; i++) studio.expose();
    studio.develop();
    await send(subject + suffix, await new Promise(done => canvas.toBlob(done, 'image/webp', 0.78)));
    studio.renderer.dispose();
  }
}

/** Turn from one direction to another the short way round. */
const around = (from, to) => from + ((to - from + PI) % (2 * PI) + 2 * PI) % (2 * PI) - PI;

// --- the page ---------------------------------------------------------------------------------

export function explore(history, { canvas, list, tip, above, hint, title, onYear }) {
  const small = min(innerWidth, innerHeight) < 560, sizes = small ? { signs: 1.7, board: 1.5 } : { signs: 1.15, board: 1.1 };
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), touch = matchMedia('(pointer: coarse)').matches;
  const camera = new THREE.PerspectiveCamera(OUTSIDE.lens, 1, 1, 500), studio = new Studio(canvas, camera), controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enablePan: false, dampingFactor: 0.08 });
  studio.scene.add(buildGround());
  /** Centre the stadium in the space the words leave: beside the years on a wide screen, below them on a tall one. */
  function centre() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    studio.aside = (w < h ? [0, (h - list.offsetTop - list.offsetHeight - title.getBoundingClientRect().top) / 2] : [(list.offsetWidth + 16) / 2, 0]).map(v => v * ratio);
  }
  const resize = () => { centre(); studio.resize(canvas.clientWidth, canvas.clientHeight, ratio); };

  // each stadium is built when it is first needed; year is null for all years
  const built = new Map(), build = year => built.get(year) ?? built.set(year, year ? buildYear(history, year, sizes) : buildAll(history, sizes)).get(year);
  const entry = year => history.years.find(y => y.year === year);
  let year, stadium, home, risen = 0, bound = null, pose = null; // bound: the year a flight is heading for

  // --- the picture: quick frames while anything moves, then exposures that settle into a photograph
  let ratio = min(devicePixelRatio || 1, 2), moved = -1e9, fresh = false, queued = false, last = 0, slow = 0, flight = null;
  const wake = () => { if (!queued) { queued = true; requestAnimationFrame(tick); } };
  const stir = () => { moved = performance.now(); fresh = false; wake(); }; // something changed, so the exposures start again
  const settled = () => min(1, studio.count / 14);
  function tick(now) {
    queued = false;
    if (flight) fly(now); else { steer(); controls.update(); }
    if (!fresh || now - moved < 160) {
      fresh = true;
      if (now - last < 400 && (slow = slow * 0.85 + (now - last) * 0.15) > 48 && ratio > 0.75) { ratio = max(0.75, ratio * 0.75); slow = 0; resize(); }
      faceViewer(stadium, camera); studio.reset(); studio.glance(); studio.mark(lit()); studio.develop(0); place(); wake();
    } else if (studio.count < EXPOSURES) { studio.expose(); studio.develop(settled()); wake(); }
    last = now;
  }
  controls.addEventListener('change', stir);

  // --- where the viewer is. One year has two homes: inside on the pitch, and above with the stands folded flat
  function homes() {
    const w = canvas.clientWidth, h = canvas.clientHeight, tall = w < h, inside = year && facing(entry(year).focus), { azimuth } = inside || OUTSIDE;
    camera.clearViewOffset(); camera.aspect = w / h; camera.fov = OUTSIDE.lens;
    if (year) stadium.pose(0); else stadium.model.updateMatrixWorld(true);
    const view = frame(camera, outline(stadium), { elevation: rad(tall ? 52 : 34), azimuth, margin: tall ? 0.03 : 0.1, room: tall ? [1, (title.getBoundingClientRect().top - list.offsetHeight) / h] : [1 - list.offsetWidth / w, 1] });
    const outside = { ...view, polar: rad(tall ? 38 : 56), azimuth, lens: OUTSIDE.lens, risen: 0, up: 1 };
    return year ? { above: outside, inside: { ...inside, lens: max(INSIDE.lens, 2 * 180 / PI * atan(0.28 / camera.aspect)) } } : { above: outside };
  }
  /** Where the camera is now, in the same terms as a home. */
  const here = () => ({ target: controls.target.clone(), distance: controls.getDistance(), polar: controls.getPolarAngle(), azimuth: controls.getAzimuthalAngle(), lens: camera.fov, risen, up: 1 });
  const outward = distance => clamp(log(distance / home.inside.distance) / log(home.above.distance / home.inside.distance)); // 0 inside, 1 above

  function assume(next) {
    pose = next; aim(camera, pose); risen = pose.risen;
    if (year) stadium.pose(risen, pose.up);
    daylight();
  }
  /** The sun stays behind the viewer's left shoulder, so it moves as the view rises out of the stadium. */
  function daylight() {
    const above = home.above.azimuth - OUTSIDE.sun;
    studio.light(year ? mix(above, around(above, home.inside.azimuth - INSIDE.sun), risen) : above);
  }

  /** Between the pitch and the sky, the stands fold flat and the lens grows longer, so every month comes into view. */
  function steer() {
    if (!year) { Object.assign(controls, { minDistance: home.above.distance * 0.3, maxDistance: home.above.distance * 1.25, minPolarAngle: 0.25, maxPolarAngle: 1.45, rotateSpeed: 0.55, zoomSpeed: 1 }); return; }
    const distance = controls.getDistance(), out = outward(distance), next = 1 - smooth(out, 0.12, 0.62), lens = mix(home.inside.lens, home.above.lens, out);
    const target = home.inside.target.clone().lerp(home.above.target, smooth(out)), lowest = acos(clamp((clearance(distance, next) - target.y) / distance, -1, 1));
    camera.position.add(target.clone().sub(controls.target)); controls.target.copy(target);
    Object.assign(controls, { minDistance: 1.2, maxDistance: home.above.distance * 1.2, minPolarAngle: mix(0.8, 0.25, out), maxPolarAngle: min(lowest, mix(1.8, 1.2, smooth(out, 0, 0.5))), rotateSpeed: out < 0.3 ? -0.3 : 0.55, zoomSpeed: 2.2 });
    if (next !== risen) { risen = next; stadium.pose(risen); daylight(); stir(); }
    if (lens !== camera.fov) { camera.fov = lens; camera.near = clamp(distance / 20, 0.1, 3); camera.updateProjectionMatrix(); stir(); }
  }

  // --- flights
  /** Straight above the centre spot, close enough that only grass is in view. The stands can change here unseen. */
  const overhead = azimuth => ({ target: new THREE.Vector3(), distance: 6, polar: 0, azimuth, lens: min(45, 2 * 180 / PI * atan(0.78 / sqrt(1 + camera.aspect ** 2))), risen: 0, up: 0 });
  function between(a, b, t, { rise = t, up = t, bump = 0 } = {}) {
    return {
      target: a.target.clone().lerp(b.target, t), distance: exp(mix(log(a.distance), log(b.distance), t)), polar: mix(a.polar, b.polar, t) - bump * sin(PI * t),
      azimuth: mix(a.azimuth, b.azimuth, t), lens: mix(a.lens, b.lens, t), risen: mix(a.risen, b.risen, rise), up: mix(a.up, b.up, up),
    };
  }
  function begin(steps, done) {
    drop(); controls.enabled = false;
    flight = { steps, done, start: null }; stir();
  }
  function fly(now) {
    flight.start ??= now;
    let t = now - flight.start, step;
    while ((step = flight.steps[0]) && t >= step.ms) { // finish each step exactly before the next begins
      if (step.pose) assume(step.pose(1)); step.then?.(); flight.steps.shift(); flight.start += step.ms; t -= step.ms;
    }
    if (step) assume(step.pose(t / step.ms)); else land();
    moved = now;
  }
  function land() {
    const { done } = flight, end = done.pose; flight = null;
    controls.enabled = true; controls.enableDamping = false; // drop any spin that is still going
    controls.target.copy(end.target); aim(camera, end); steer(); controls.update();
    controls.enableDamping = !calm.matches;
    done.then?.();
  }
  const settle = (end, then) => { assume(end); flight = { steps: [], done: { pose: end, then } }; land(); stir(); };

  /** Change the stadium for that of another year, or of all years. */
  function change(to) {
    year = to; stadium = build(to); home = homes();
    studio.show(stadium.model, stadium.radius); daylight();
    above.textContent = year ? 'From above' : 'Reset view'; above.dataset.to = year ? 'above' : 'home';
    canvas.setAttribute('aria-label', year
      ? `Inside the stadium of ${year}, with ${contributions(entry(year).total)}: a stand for each month and a tower for each active day. Use the left and right arrow keys to step through the days.`
      : `Model stadium with ${contributions(history.total)} since ${history.since.slice(0, 4)}: a tier for each year and a tower for each active day. Use the left and right arrow keys to step through the days, and Enter to go inside a year.`);
    title.textContent = year ? `${year}: ${contributions(entry(year).total)}` : `${contributions(history.total)} since ${history.since.slice(0, 4)}`;
    hint.textContent = year ? `Drag to look around, ${touch ? 'pinch' : 'scroll out'} to rise above. ${touch ? 'Tap' : 'Point at'} a tower for its day.` : `Drag to turn, ${touch ? 'pinch' : 'scroll'} to zoom. Choose a year or its tier to go inside.`;
    onYear(year); centre();
  }

  /** Build a stadium and draw it once out of sight, so that nothing stutters when it is needed. */
  function ready(to) {
    if (built.has(to)) return;
    const next = build(to);
    if (stadium) studio.warm(next.model);
  }

  /** Go to a year, or to all years with null, and there to a month and a day if they are given. */
  function go(to, { month, day, instant = calm.matches } = {}) {
    const from = stadium && (flight ? pose : here()), old = year, enter = pose => (month === undefined ? pose : { ...pose, azimuth: facing(month).azimuth });
    const arrive = () => { if (day) { pinned = day; show(); } };
    bound = to; ready(to);
    if (!stadium || instant) { drop(); change(to); settle(to ? enter(home.inside) : home.above, arrive); return; }
    if (to === old) return move(to ? enter(home.inside) : home.above, arrive);
    if (to && old && risen > 0.5) { // from one year to the next: the towers sink, the stands change and new ones rise
      let end; const down = { ...from, up: 0 };
      begin([
        { ms: 320, pose: t => between(from, down, smooth(t)), then: () => { change(to); end = enter(home.inside); end.azimuth = around(from.azimuth, end.azimuth); } },
        { ms: 900, pose: t => between(down, end, smooth(t), { up: smooth(t, 0.25, 1) }) },
      ], { get pose() { return end; }, then: arrive });
      return;
    }
    let end, over; // otherwise dive to the pitch, change the stands while only grass is in view, and look up
    const guess = to ? facing(month ?? entry(to).focus).azimuth : OUTSIDE.azimuth;
    const turn = around(from.azimuth, guess), half = overhead(mix(from.azimuth, turn, 0.5));
    if (old) half.risen = from.risen;
    begin([
      { ms: old ? 900 : 1300, pose: t => between(from, half, t * t * (1.8 - 0.8 * t), { up: smooth(t, 0, 0.5), rise: 0 }), then: () => { change(to); over = { ...half, risen: 0 }; end = to ? enter(home.inside) : { ...home.above }; end.azimuth = turn; } },
      { ms: to ? 1900 : 1300, pose: t => { const e = 1 - (1 - t) ** 2.4; return between(over, end, e, { rise: smooth(t, 0.05, 0.7), up: smooth(t, 0.4, 1) }); } },
    ], { get pose() { return end; }, then: arrive });
  }
  /** Move within the same stadium. */
  function move(to, then) {
    const from = here(), end = { ...to, azimuth: around(from.azimuth, to.azimuth) }, far = Math.abs(log(end.distance / from.distance));
    if (calm.matches) return settle(end, then);
    begin([{ ms: far > 0.7 ? 1500 : 650, pose: t => between(from, end, smooth(t), { bump: far > 0.7 && year ? 0.42 : 0 }) }], { pose: end, then });
  }

  // --- pointing: what is under the pointer
  const ray = new THREE.Raycaster(), spot = new THREE.Vector2(), point = new THREE.Vector3();
  const onScreen = v => { point.copy(v).project(camera); return [(point.x + 1) / 2 * canvas.clientWidth, (1 - point.y) / 2 * canvas.clientHeight, point.z]; };
  function under(x, y, reach) {
    spot.set(x / canvas.clientWidth * 2 - 1, 1 - y / canvas.clientHeight * 2); ray.setFromCamera(spot, camera);
    const hit = ray.intersectObjects(stadium.solids, false)[0], found = hit && stadium.find(hit);
    if (reach && !found?.day?.count) { // fingers are wider than towers
      const near = stadium.days.map(day => { const [a, b, z] = onScreen(stadium.top(day)); return [z < 1 ? hypot(x - a, y - b - 10) : 1e9, day]; }).sort((p, q) => p[0] - q[0])[0];
      if (near && near[0] < reach) return { day: near[1], year: near[1].year, month: near[1].month };
    }
    return found ? { ...found, x, y } : null;
  }

  // --- the plate that names what is there
  let hovered = null, pinned = null, shown = null, armed = null;
  let lamp = null; // the tower that is lit up
  function lit() {
    if (!shown?.count) return null;
    if (lamp?.day !== shown || lamp.risen !== risen) { lamp?.mesh.geometry.dispose(); lamp = { day: shown, risen, mesh: stadium.shape(shown) }; }
    return lamp.mesh;
  }
  function words(what) {
    if (what.key) return [what.state === 'ahead' ? 'Still to come' : what.state === 'before' ? 'Before joining GitHub' : contributions(what.count), fullDate(what.key)];
    return year ? [contributions(entry(year).months[what.month]), `${monthName(what.month)} ${year}`] : [contributions(entry(what.year).total), String(what.year)];
  }
  function place() {
    if (!shown) return;
    const [x, y, z] = shown.key ? onScreen(stadium.top(shown)) : [shown.x, shown.y, 0], half = tip.offsetWidth / 2 + 8;
    tip.style.visibility = z < 1 && x > -40 && x < canvas.clientWidth + 40 ? '' : 'hidden';
    tip.style.transform = `translate(${round(clamp(x, half, canvas.clientWidth - half) - tip.offsetWidth / 2)}px, ${round(max(8, y - tip.offsetHeight - 14))}px)`;
  }
  /** A day stands for itself; anywhere else the plate follows the pointer. */
  const subject = found => found && (found.day || (year || found.year ? { year: found.year, month: found.month, x: found.x, y: found.y } : null));
  function show() {
    const what = pinned || hovered, same = what === shown || (what && shown && !what.key && !shown.key && what.year === shown.year && what.month === shown.month);
    shown = what; tip.hidden = !what;
    if (what) {
      if (!same) {
        const [count, name] = words(what); tip.children[0].textContent = count; tip.children[1].textContent = name;
        tip.children[2].textContent = year ? '' : armed ? `Tap again to go inside ${what.year}` : `Click to go inside ${what.year}`;
        tip.classList.toggle('quiet', !count.match(/^\d/));
      }
      place();
    }
    if (!same) { studio.mark(lit()); if (studio.count) studio.develop(settled()); else stir(); }
  }
  /** Forget what was pointed at. */
  function drop() { hovered = pinned = armed = null; if (shown) show(); }

  let down = null;
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || e.buttons || flight) return;
    const found = under(e.offsetX, e.offsetY); hovered = subject(found);
    canvas.style.cursor = found && (!year || found.day?.count) ? 'pointer' : ''; show();
  });
  canvas.addEventListener('pointerleave', () => { hovered = null; if (!flight) show(); });
  canvas.addEventListener('pointerdown', e => { down = [e.offsetX, e.offsetY]; });
  canvas.addEventListener('pointerup', e => {
    if (!down || flight || hypot(e.offsetX - down[0], e.offsetY - down[1]) > 6) return;
    const mouse = e.pointerType === 'mouse', found = under(e.offsetX, e.offsetY, mouse ? 0 : 24), what = subject(found);
    if (year) { pinned = what && what !== pinned ? what : null; hovered = mouse ? what : null; show(); return; }
    if (found && (mouse || armed === found.year)) { choose(found.year, { month: found.month, day: found.day }); return; }
    armed = found?.year ?? null; pinned = what; shown = null; show(); // a first touch names it, a second goes in
  });
  canvas.addEventListener('keydown', e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key], { days } = stadium;
    if (step && days.length && !flight) {
      const i = days.indexOf(shown), day = days[i < 0 ? (step > 0 ? 0 : days.length - 1) : (i + step + days.length) % days.length], [x, y, z] = onScreen(stadium.top(day));
      const pin = () => { pinned = day; show(); };
      if (year && !(z < 1 && x > 60 && x < canvas.clientWidth - 60 && y > 40 && y < canvas.clientHeight)) move({ ...here(), azimuth: facing(day.month).azimuth }, pin); else pin();
      e.preventDefault();
    }
    if (e.key === 'Enter' && !year && shown) choose(shown.year, { month: shown.month, day: shown.key && shown });
    if (e.key === 'Escape') { if (pinned || hovered) drop(); else if (year) choose(null); }
  });

  // --- the address names the view, so the browser's back button and links to a year work
  const named = () => { const n = +location.hash.slice(1); return history.years.some(y => y.year === n) ? n : null; };
  function choose(to, where) {
    if (named() !== to) try { window.history.pushState(null, '', `#${to || 'all'}`); } catch { /* a sandboxed page has no address to change */ }
    go(to, where);
  }
  addEventListener('popstate', () => go(named()));

  above.addEventListener('click', () => { if (!flight) move(!year ? home.above : above.dataset.to === 'above' ? home.above : home.inside); });
  controls.addEventListener('change', () => { if (year && !flight) { const to = outward(controls.getDistance()) > 0.5 ? 'inside' : 'above'; if (above.dataset.to !== to) { above.dataset.to = to; above.textContent = to === 'above' ? 'From above' : 'Go inside'; } } });
  canvas.addEventListener('webglcontextrestored', () => location.reload()); // a phone may drop the drawing of a page in the background
  new ResizeObserver(() => {
    resize();
    if (!stadium) return;
    const inside = !flight ? risen > 0.5 : bound !== year ? !!bound : flight.done.pose.risen > 0.5; flight = null; // finish a flight at once
    if (bound !== year) change(bound); else home = homes();
    settle(year && inside ? home.inside : home.above);
  }).observe(canvas);
  resize();
  go(named(), { instant: true });
  const latest = history.years.findLast(y => y.total)?.year;
  if (latest && !year) (window.requestIdleCallback || setTimeout)(() => ready(latest)); // the year most people will choose

  return {
    choose, get year() { return year; }, get days() { return stadium.days; }, get moving() { return !!flight; }, get progress() { return studio.count / EXPOSURES; }, get risen() { return risen; },
    find: (x, y) => under(x, y)?.day?.key, locate: key => onScreen(stadium.top(history.years.flatMap(y => y.days).find(d => d.key === key))),
  };
}
