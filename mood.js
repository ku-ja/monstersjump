// ディスクのまわりの雰囲気づくり（背景を暗くする・光・舞い上がる粒）
import * as THREE from "three";

const DARKNESS = 0.8; // 0で暗くしない、1で真っ暗
const PARTICLES = 48;
const LEVELS_PER_SECOND = 10;

// 音の強弱。事前に計算したデータを使うので、スマホの音の再生には影響しない
let levels = null;
fetch("./assets/levels.json")
  .then((response) => (response.ok ? response.json() : null))
  .then((data) => { levels = data; })
  .catch(() => {}); // なくても光の揺れがなくなるだけ

function levelAt(seconds) {
  if (!levels) return 0.4;
  const at = seconds * LEVELS_PER_SECOND;
  const index = Math.floor(at);
  const a = levels[index] ?? 0;
  const b = levels[index + 1] ?? a;
  return (a + (b - a) * (at - index)) / 99;
}

function createBackdrop() {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      size: { value: new THREE.Vector2(1, 1) },
      center: { value: new THREE.Vector2() },
      axisA: { value: new THREE.Vector2(1, 0) },
      axisB: { value: new THREE.Vector2(0, 1) },
      dark: { value: 0 },
      glow: { value: 0 },
    },
    vertexShader: `
      void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    // 画面上のディスクは楕円なので、2本の半径を使って「中心から半径何個ぶん離れたか」を求める
    fragmentShader: `
      precision highp float;
      uniform vec2 size, center, axisA, axisB;
      uniform float dark, glow;
      void main() {
        vec2 p = gl_FragCoord.xy - center;
        float det = axisA.x * axisB.y - axisA.y * axisB.x;
        if (abs(det) < 1.0) det = 1.0;
        vec2 k = vec2(p.x * axisB.y - p.y * axisB.x, axisA.x * p.y - axisA.y * p.x) / det;
        float d = length(k);

        float shade = dark * mix(0.72, 1.0, smoothstep(1.0, 2.6, d)) * smoothstep(0.9, 1.02, d);
        float halo = glow * exp(-3.2 * max(d - 1.0, 0.0)) * smoothstep(0.96, 1.02, d);
        float low = 1.0 - smoothstep(0.0, 0.65, gl_FragCoord.y / size.y);
        float stage = glow * 0.35 * low * smoothstep(1.0, 1.4, d);

        vec3 ink = vec3(0.05, 0.03, 0.045);
        vec3 red = vec3(0.86, 0.13, 0.18);
        vec3 gold = vec3(1.0, 0.72, 0.32);
        vec3 tint = mix(red, gold, exp(-9.0 * max(d - 1.0, 0.0)));
        float light = clamp(halo * 0.85 + stage, 0.0, 0.9);
        float alpha = light + shade * (1.0 - light);
        vec3 color = (tint * light + ink * shade * (1.0 - light)) / max(alpha, 0.001);
        gl_FragColor = vec4(color, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

function createGlowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.3, "rgba(255,255,255,0.5)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

function createParticles() {
  const positions = new THREE.BufferAttribute(new Float32Array(PARTICLES * 3), 3);
  const colors = new THREE.BufferAttribute(new Float32Array(PARTICLES * 3), 3);
  const seeds = Array.from({ length: PARTICLES }, () => ({
    angle: Math.random() * Math.PI * 2,
    radius: 0.5 + Math.random() * 0.4,
    speed: 0.12 + Math.random() * 0.2,
    phase: Math.random(),
  }));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", positions);
  geometry.setAttribute("color", colors);

  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    map: createGlowTexture(),
    vertexColors: true,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    sizeAttenuation: false,
    // 光だけを足し、カメラ映像を隠さない
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  }));
  points.frustumCulled = false;
  points.renderOrder = 2;

  const update = (time, strength) => {
    seeds.forEach((seed, i) => {
      const life = (seed.phase + time * seed.speed) % 1;
      const angle = seed.angle - time * 0.25;
      const radius = seed.radius + life * 0.25;
      // zはディスクの面から手前への高さ
      positions.setXYZ(i, Math.cos(angle) * radius, Math.sin(angle) * radius, life * 0.5);
      const bright = Math.sin(life * Math.PI) * strength;
      colors.setXYZ(i, bright, bright * 0.8, bright * 0.45);
    });
    positions.needsUpdate = true;
    colors.needsUpdate = true;
  };
  return { points, update };
}

export function createMood({ renderer, scene, camera }, anchor) {
  const backdrop = createBackdrop();
  const particles = createParticles();
  scene.add(backdrop);
  anchor.group.add(particles.points);

  const { uniforms } = backdrop.material;
  const center = new THREE.Vector3();
  const edge = new THREE.Vector3();
  let presence = 0; // 0: ふつうの景色、1: 演出中
  let level = 0;

  const toPixels = (vector, x, y) => {
    vector.set(x, y, 0).applyMatrix4(anchor.group.matrix).project(camera);
    vector.x = (vector.x * 0.5 + 0.5) * uniforms.size.value.x;
    vector.y = (vector.y * 0.5 + 0.5) * uniforms.size.value.y;
  };

  return {
    update(dt, time, visible, sounding, seconds) {
      presence += ((visible ? 1 : 0) - presence) * (1 - Math.exp(-(visible ? 2 : 4) * dt));
      level += ((sounding ? levelAt(seconds) : 0) - level) * (1 - Math.exp(-8 * dt));

      renderer.getDrawingBufferSize(uniforms.size.value);
      if (visible) {
        toPixels(center, 0, 0);
        uniforms.center.value.set(center.x, center.y);
        toPixels(edge, 0.5, 0);
        uniforms.axisA.value.set(edge.x - center.x, edge.y - center.y);
        toPixels(edge, 0, 0.5);
        uniforms.axisB.value.set(edge.x - center.x, edge.y - center.y);
      }
      backdrop.visible = presence > 0.005;
      uniforms.dark.value = DARKNESS * presence;
      uniforms.glow.value = presence * (0.4 + 0.6 * level);

      const radius = uniforms.axisA.value.length() / renderer.getPixelRatio();
      particles.points.material.size = Math.max(4, radius * 0.07);
      particles.update(time, presence * (0.5 + 0.5 * level));
    },
  };
}
