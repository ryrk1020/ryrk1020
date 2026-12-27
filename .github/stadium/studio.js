// Photographs a scene: many renders, each with the sun and sky in a slightly different place, averaged
// into one frame. That is where the soft shadows, contact shading and smooth edges come from.
import * as THREE from 'three';

const halton = (i, base) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base); } return r; };
const quad = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); return g; })();
const vertexShader = 'varying vec2 at; void main() { at = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (uniforms, fragmentShader) => {
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false }), mesh = new THREE.Mesh(quad, material);
  mesh.frustumCulled = false;
  return Object.assign(new THREE.Scene().add(mesh), { uniforms });
};

const SUN = { colour: '#ffeacd', power: 3.3, from: new THREE.Vector3(-0.7, 0.86, 0.36).normalize(), size: 0.075 };
const SKY = { high: '#a9c2f2', low: '#e6ecf5', power: 1.25 };

export class Studio {
  constructor(canvas, scene, camera) {
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.12;
    Object.assign(this, { scene, camera, flat: new THREE.Camera(), count: 0 });

    const lamp = (colour, power, map) => {
      const light = new THREE.DirectionalLight(colour, power), c = light.shadow.camera;
      light.castShadow = true; light.shadow.mapSize.set(map, map); light.shadow.normalBias = 0.018; light.shadow.bias = -0.0002;
      Object.assign(c, { left: -14, right: 14, top: 14, bottom: -14, near: 5, far: 75 });
      scene.add(light, light.target);
      return light;
    };
    this.sun = lamp(SUN.colour, SUN.power, 3072);
    this.sky = lamp('#ffffff', SKY.power * 2, 2048);
    this.fill = new THREE.HemisphereLight(SKY.low, '#2a3346', SKY.power * 0.8); // stands in for the sky while the view is moving
    scene.add(this.fill);
    scene.environment = this.room(); scene.environmentIntensity = 0.32;

    this.mean = pass({ old: { value: null }, now: { value: null }, share: { value: 1 } },
      'uniform sampler2D old, now; uniform float share; varying vec2 at; void main() { gl_FragColor = mix(texture2D(old, at), texture2D(now, at), share); }');
    this.show = pass({ still: { value: null }, live: { value: null }, mask: { value: null }, settled: { value: 0 }, texel: { value: new THREE.Vector2() }, lift: { value: 0 } }, `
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
    const size = renderer.getDrawingBufferSize(new THREE.Vector2()), target = type => new THREE.WebGLRenderTarget(size.x, size.y, { type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    for (const t of [this.frame, this.live, this.maskTarget, ...(this.sums || [])]) t?.dispose();
    this.size = size; this.frame = target(THREE.HalfFloatType); this.live = target(THREE.HalfFloatType); this.live.samples = 4;
    this.sums = [0, 1].map(() => { const t = target(renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType); t.texture.minFilter = t.texture.magFilter = THREE.NearestFilter; return t; }); this.maskTarget = target(THREE.UnsignedByteType); this.maskTarget.samples = 4;
    this.show.uniforms.texel.value.set(1.6 * ratio / size.x, 1.6 * ratio / size.y);
    this.reset();
  }

  reset() { this.count = 0; }

  aim(light, direction) { light.position.copy(direction).multiplyScalar(40); light.target.position.set(0, 0, 0); }

  into(target, scene, camera) { this.renderer.setRenderTarget(target); this.renderer.render(scene, camera); this.renderer.setRenderTarget(null); }

  /** One quick frame for while the view is moving. */
  glance() {
    this.sky.visible = false; this.fill.visible = true; this.camera.clearViewOffset(); this.aim(this.sun, SUN.from);
    this.into(this.live, this.scene, this.camera);
  }

  /** Add one more exposure to the running average. */
  expose() {
    const i = ++this.count, { x, y } = this.size, d = new THREE.Vector3(), side = new THREE.Vector3(1, 0, 0).cross(SUN.from).normalize(), up = SUN.from.clone().cross(side);
    this.sky.visible = true; this.fill.visible = false;
    const r = Math.sqrt(halton(i, 5)) * SUN.size, t = 2 * Math.PI * halton(i, 7);
    this.aim(this.sun, d.copy(SUN.from).addScaledVector(side, r * Math.cos(t)).addScaledVector(up, r * Math.sin(t)).normalize());
    const h = 0.04 + 0.96 * halton(i, 2), a = 2 * Math.PI * halton(i, 3), flat = Math.sqrt(1 - h * h);
    this.aim(this.sky, d.set(flat * Math.cos(a), h, flat * Math.sin(a)));
    this.sky.color.set(SKY.low).lerp(new THREE.Color(SKY.high), h);
    this.camera.setViewOffset(x, y, halton(i, 2) - 0.5, halton(i, 3) - 0.5, x, y);
    this.into(this.frame, this.scene, this.camera);
    this.camera.clearViewOffset();
    const u = this.mean.uniforms; u.old.value = this.sums[0].texture; u.now.value = this.frame.texture; u.share.value = 1 / i;
    this.into(this.sums[1], this.mean, this.flat); this.sums.reverse();
  }

  /** Light up one object without disturbing the finished exposure. */
  mark(object) {
    this.marked = object || null;
    if (!object) return;
    this.maskMaterial ||= new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const alone = new THREE.Mesh(object.geometry, this.maskMaterial); object.updateWorldMatrix(true, false); alone.matrixAutoUpdate = false; alone.matrix.copy(object.matrixWorld);
    this.into(this.maskTarget, new THREE.Scene().add(alone), this.camera);
  }

  develop(blend = 1) {
    const u = this.show.uniforms; u.still.value = this.sums[0].texture; u.live.value = this.live.texture; u.mask.value = this.maskTarget.texture; u.settled.value = blend; u.lift.value = this.marked ? 1 : 0;
    this.renderer.render(this.show, this.flat);
  }
}
