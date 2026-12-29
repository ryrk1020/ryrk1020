// Photographs a scene: many renders, each with the sun and sky in a slightly different place, averaged
// into one frame. That is where the soft shadows, contact shading and smooth edges come from.
import * as THREE from 'three';

const halton = (i, base) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base); } return r; };
const quad = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const vertexShader = 'varying vec2 at; void main() { at = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (uniforms, fragmentShader) => {
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false }), mesh = new THREE.Mesh(quad, material);
  mesh.frustumCulled = false;
  return Object.assign(new THREE.Scene().add(mesh), { uniforms });
};

const SUN = { colour: '#ffeacd', power: 3.3, height: 0.86, reach: 0.787, size: 0.075 };
const SKY = { high: '#a9c2f2', low: '#e6ecf5', power: 1.25 };

export class Studio {
  constructor(canvas, camera) {
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.12;
    const scene = new THREE.Scene();
    Object.assign(this, { scene, camera, flat: new THREE.Camera(), count: 0, from: new THREE.Vector3(), aside: [0, 0] });

    const lamp = (colour, power, map) => {
      const light = new THREE.DirectionalLight(colour, power);
      light.castShadow = true; light.shadow.mapSize.set(map, map); light.shadow.normalBias = 0.018; light.shadow.bias = -0.0002;
      Object.assign(light.shadow.camera, { near: 5, far: 75 });
      scene.add(light, light.target);
      return light;
    };
    this.sun = lamp(SUN.colour, SUN.power, 3072);
    this.sky = lamp('#ffffff', SKY.power * 2, 2048);
    this.fill = new THREE.HemisphereLight(SKY.low, '#2a3346', SKY.power * 0.8); // stands in for the sky while the view is moving
    scene.add(this.fill, this.dome());
    scene.environment = this.room(); scene.environmentIntensity = 0.32;

    this.mean = pass({ old: { value: null }, now: { value: null }, share: { value: 1 } },
      'uniform sampler2D old, now; uniform float share; varying vec2 at; void main() { gl_FragColor = mix(texture2D(old, at), texture2D(now, at), share); }');
    this.print = pass({ still: { value: null }, live: { value: null }, mask: { value: null }, settled: { value: 0 }, texel: { value: new THREE.Vector2() }, lift: { value: 0 } }, `
      uniform sampler2D still, live, mask; uniform float settled, lift; uniform vec2 texel; varying vec2 at;
      void main() {
        vec3 c = mix(texture2D(live, at).rgb, texture2D(still, at).rgb, settled);
        if (lift > 0.0) {
          float inside = texture2D(mask, at).r, around = 0.0;
          for (int i = 0; i < 12; i++) { float a = float(i) * 0.5236; around = max(around, texture2D(mask, at + vec2(cos(a), sin(a)) * texel).r); }
          c = mix(c, c * 1.35 + 0.05, inside * lift);
          c = mix(c, vec3(1.6), clamp(around - inside, 0.0, 1.0) * lift);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
      }`);
  }

  /** Move the sun to `azimuth`. */
  light(azimuth) { this.from.set(Math.sin(azimuth) * SUN.reach, SUN.height, Math.cos(azimuth) * SUN.reach).normalize(); }

  /** Put a stadium in the studio, in place of the one that is there. */
  show(model, radius) {
    if (this.model) this.scene.remove(this.model);
    this.scene.add(this.model = model);
    for (const { shadow } of [this.sun, this.sky]) { const c = shadow.camera, r = radius + 2; Object.assign(c, { left: -r, right: r, top: r, bottom: -r }); c.updateProjectionMatrix(); }
    this.reset();
  }

  /** Draw another stadium once, out of sight, so its textures and shaders are ready. */
  warm(model) {
    this.scene.add(model); const hidden = this.model; hidden.visible = false;
    this.into(this.live, this.scene, this.camera);
    hidden.visible = true; this.scene.remove(model);
  }

  /** Dusk beyond the stands: a little light left at the horizon. */
  dome() {
    const g = new THREE.SphereGeometry(180, 48, 48), { position } = g.attributes, stops = [[-1, '#0b111b'], [0, '#22344a'], [0.12, '#18263a'], [0.4, '#0d1623'], [1, '#080d15']].map(([h, c]) => [h, new THREE.Color(c)]);
    const colours = [], c = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      const h = position.getY(i) / 180, k = Math.min(stops.length - 2, stops.findLastIndex(s => h >= s[0])), [[h0, c0], [h1, c1]] = [stops[Math.max(0, k)], stops[Math.max(0, k) + 1]];
      c.lerpColors(c0, c1, (h - h0) / (h1 - h0)); colours.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
  }

  /** A plain studio for the metal parts to reflect: dark room, two softboxes and a window. */
  room() {
    const s = new THREE.Scene(), glow = (w, h, x, y, z, power, colour = '#ffffff') => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(power), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
    };
    s.add(new THREE.Mesh(new THREE.SphereGeometry(40), new THREE.MeshBasicMaterial({ color: '#39465c', side: THREE.BackSide })));
    glow(16, 9, -14, 12, 5, 7, '#fff0dd'); glow(12, 12, 12, 14, -8, 3.5, '#cfe0ff'); glow(26, 3, 0, 5, 22, 1.6);
    const maker = new THREE.PMREMGenerator(this.renderer), map = maker.fromScene(s, 0.02).texture;
    maker.dispose();
    return map;
  }

  resize(width, height, ratio) {
    const { renderer } = this; renderer.setPixelRatio(ratio); renderer.setSize(width, height, false);
    const size = this.size = renderer.getDrawingBufferSize(new THREE.Vector2()), float = renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType;
    const target = (type, options) => Object.assign(new THREE.WebGLRenderTarget(size.x, size.y, { type, ...options }));
    for (const t of [this.frame, this.live, this.outline, ...(this.sums || [])]) t?.dispose();
    this.frame = target(THREE.HalfFloatType);
    this.live = target(THREE.HalfFloatType, { samples: 4 });
    this.outline = target(THREE.UnsignedByteType, { samples: 4 });
    this.sums = [0, 1].map(() => target(float, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
    this.print.uniforms.texel.value.set(1.6 * ratio / size.x, 1.6 * ratio / size.y);
    this.reset();
  }

  reset() { this.count = 0; }

  aim(light, direction) { light.position.copy(direction).multiplyScalar(40); light.target.position.set(0, 0, 0); }

  into(target, scene, camera) { this.renderer.setRenderTarget(target); this.renderer.render(scene, camera); this.renderer.setRenderTarget(null); }

  /** Move the middle of the picture by `aside` pixels, to leave room for the list of years. */
  centre(dx = 0, dy = 0) { const { x, y } = this.size, [w, h] = this.aside; this.camera.setViewOffset(x, y, w + dx, h + dy, x, y); }

  /** One quick frame for while the view is moving. */
  glance() {
    this.sky.visible = false; this.fill.visible = true; this.centre(); this.aim(this.sun, this.from);
    this.into(this.live, this.scene, this.camera);
  }

  /** Add one more exposure to the running average. */
  expose() {
    const i = ++this.count, { from } = this, d = new THREE.Vector3(), side = new THREE.Vector3(1, 0, 0).cross(from).normalize(), up = from.clone().cross(side);
    this.sky.visible = true; this.fill.visible = false;
    const r = Math.sqrt(halton(i, 5)) * SUN.size, t = 2 * Math.PI * halton(i, 7);
    this.aim(this.sun, d.copy(from).addScaledVector(side, r * Math.cos(t)).addScaledVector(up, r * Math.sin(t)).normalize());
    const h = 0.04 + 0.96 * halton(i, 2), a = 2 * Math.PI * halton(i, 3), flat = Math.sqrt(1 - h * h);
    this.aim(this.sky, d.set(flat * Math.cos(a), h, flat * Math.sin(a)));
    this.sky.color.set(SKY.low).lerp(new THREE.Color(SKY.high), h);
    this.centre(halton(i, 2) - 0.5, halton(i, 3) - 0.5);
    this.into(this.frame, this.scene, this.camera);
    this.centre();
    const u = this.mean.uniforms; u.old.value = this.sums[0].texture; u.now.value = this.frame.texture; u.share.value = 1 / i;
    this.into(this.sums[1], this.mean, this.flat); this.sums.reverse();
  }

  /** Light up one object without disturbing the finished exposure. */
  mark(object) {
    this.marked = object || null;
    if (!object) return;
    this.white ||= new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const alone = new THREE.Mesh(object.geometry, this.white); object.updateWorldMatrix(true, false); alone.matrixAutoUpdate = false; alone.matrix.copy(object.matrixWorld);
    this.into(this.outline, new THREE.Scene().add(alone), this.camera);
  }

  /** Show the finished exposure, or the quick frame, or something between the two. */
  develop(settled = 1) {
    const u = this.print.uniforms; u.still.value = this.sums[0].texture; u.live.value = this.live.texture; u.mask.value = this.outline.texture; u.settled.value = settled; u.lift.value = this.marked ? 1 : 0;
    this.renderer.render(this.print, this.flat);
  }
}
