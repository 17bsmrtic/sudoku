// A live fire around a button, drawn with WebGL. Plain TypeScript, no Angular in it.
//
// One shader paints everything soft: two layers of flame, smoke, glow, and the cracked coals on the
// button itself. A second one draws the sparks as points. Distances are CSS pixels, with y going up.

/** How far the fire reaches past the button on each side. fire.css gives the element the same size. */
export const REACH = { top: 124, side: 34, bottom: 20 };

const QUAD = `
attribute vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }`;

const FIRE = `
precision highp float;
uniform vec2 size;      // of the canvas
uniform float ratio;    // drawn pixels per CSS pixel
uniform vec4 box;       // the button: center, then half its width and height
uniform float time;
uniform float power;    // 0 is out, 1 is burning, above 1 is flaring up
uniform float wind;
uniform float night;    // 1 in the dark theme

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
const mat2 TURN = mat2(0.80, 0.60, -0.60, 0.80);
float fbm(vec2 p) {
  float sum = 0.0, part = 0.5;
  for (int i = 0; i < 5; i++) { sum += part * noise(p); p = TURN * p * 2.03 + 17.1; part *= 0.5; }
  return sum / 0.97;
}
float fbm3(vec2 p) {
  return (noise(p) * 0.5 + noise(TURN * p * 2.03 + 17.1) * 0.25 + noise(p * 4.1 + 31.7) * 0.125) / 0.875;
}

float roundBox(vec2 p, vec2 half_, float r) {
  vec2 q = abs(p) - half_ + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// Temperature to color, from soot red through orange to nearly white.
vec3 ember(float h) {
  vec3 c = mix(vec3(0.30, 0.02, 0.01), vec3(0.80, 0.07, 0.02), smoothstep(0.02, 0.24, h));
  c = mix(c, vec3(1.00, 0.33, 0.03), smoothstep(0.20, 0.46, h));
  c = mix(c, vec3(1.00, 0.66, 0.10), smoothstep(0.42, 0.68, h));
  c = mix(c, vec3(1.00, 0.91, 0.45), smoothstep(0.64, 0.88, h));
  return mix(c, vec3(1.00, 0.99, 0.90), smoothstep(0.86, 1.12, h));
}

// One layer of fire. Returns heat: 0 or less is empty air.
float flame(vec2 p, float grain, float speed, float tall, float seed) {
  float top = box.w;
  float rise = p.y - top;
  float up = max(rise, 0.0);

  // The higher it gets, the more the fire sways and leans with the wind.
  float sway = (noise(vec2(p.x * 0.012 + seed, time * 0.9)) - 0.5) * 26.0 + wind * 22.0;
  p.x -= sway * smoothstep(0.0, 90.0, up);

  // Tongues: some stretches of the button burn taller than others, and they wander.
  float tongues = noise(vec2(p.x / 26.0 + seed * 3.1, time * 0.85 + seed)) * 0.62
                + noise(vec2(p.x / 11.0 - seed, time * 1.7)) * 0.38;
  float height = tall * power * mix(0.30, 1.22, tongues * tongues * 1.5);

  // Turbulence flows upward, and bends itself on the way.
  vec2 q = vec2(p.x / grain, p.y / (grain * 1.9) - time * speed);
  vec2 bend = vec2(fbm3(q * 0.9 + vec2(seed, time * 0.25)), fbm3(q * 0.9 + vec2(5.2 - seed, 1.3 - time * 0.2))) - 0.5;
  float turb = fbm(q + bend * 1.7 + seed);
  // Thin bright filaments, like the edges of folding sheets of gas.
  float sheet = 1.0 - abs(2.0 * fbm3(q * 1.35 + bend * 2.6 - seed) - 1.0);

  // Flames also climb the sides, thin at the foot and fuller at the shoulders.
  float out_ = max(abs(p.x) - box.z + 3.0, 0.0);
  float climb = clamp((p.y + top) / (2.0 * top), 0.0, 1.0);
  float side = out_ / (2.0 + 13.0 * climb * climb * min(power, 1.2) + 5.0 * tongues * climb);
  float v = up / max(height, 1.0);
  float body = 1.0 - sqrt(v * v + side * side * mix(1.0, 0.5, smoothstep(0.0, 26.0, up)));

  float rough = 0.30 + 1.15 * smoothstep(0.0, 0.75, v) + 0.5 * min(side, 1.0);
  float heat = body * 1.05 + (turb - 0.52) * 1.75 * rough + (sheet - 0.72) * 0.55 * rough;
  // Under the button nothing burns.
  return heat - 1.6 * (1.0 - smoothstep(-top - 1.0, -top + 9.0 + 6.0 * tongues, p.y));
}

// The face of the button: charred plates with fire showing through the cracks.
vec3 coals(vec2 p, float edge) {
  vec2 q = p / 13.0 + (fbm3(p / 17.0) - 0.5) * 0.9;
  vec2 cell = floor(q), f = fract(q);
  float near = 8.0; vec2 to = vec2(0.0), home = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 r = g + hash2(cell + g) - f;
    float d = dot(r, r);
    if (d < near) { near = d; to = r; home = g; }
  }
  float crack = 8.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 g = home + vec2(float(x), float(y));
    vec2 r = g + hash2(cell + g) - f;
    if (dot(to - r, to - r) > 0.0001) crack = min(crack, dot(0.5 * (to + r), normalize(r - to)));
  }
  float plate = hash(cell + home);
  // Some cracks gape and some are hairlines.
  float gape = mix(0.25, 1.9, smoothstep(0.30, 0.75, noise(p / 21.0 + 40.0)));
  float breath = fbm3(p / 34.0 + vec2(time * 0.10, -time * 0.32));
  float pulse = 0.55 + 0.45 * sin(time * (0.7 + plate) + plate * 40.0);
  float hot = smoothstep(0.22, 0.72, breath) * power;

  float grit = fbm(p / 3.2);
  vec3 c = mix(vec3(0.085, 0.035, 0.028), vec3(0.24, 0.075, 0.045), grit * (0.55 + 0.6 * plate));
  c += vec3(0.42, 0.055, 0.01) * hot * pulse * 0.55;                        // plates glow from within
  c += vec3(0.95, 0.20, 0.02) * exp(-crack * 11.0 / (0.4 + 0.6 * gape)) * (0.12 + 0.95 * hot) * min(gape, 1.0);    // light spilling from a crack
  c = mix(c, ember(0.42 + 0.62 * hot), (1.0 - smoothstep(0.012 * gape, 0.030 + 0.050 * gape, crack)) * (0.30 + 0.70 * hot) * mix(0.35, 1.0, min(gape, 1.0)));
  // Quieter behind the words, hotter toward the rim and the top.
  float words = exp(-dot(p / vec2(62.0, box.w * 0.80), p / vec2(62.0, box.w * 0.80)));
  c *= 1.0 - 0.62 * words;
  float rim = exp(edge / 3.2);
  c += vec3(1.0, 0.36, 0.05) * rim * (0.55 + 0.45 * breath) * (0.55 + 0.45 * p.y / box.w) * power;
  return c;
}

// Lays one color over what is already there. Alpha is premultiplied throughout.
vec4 over(vec4 under, vec3 c, float a) { return vec4(c * a, a) + under * (1.0 - a); }

void main() {
  vec2 p = gl_FragCoord.xy / ratio - box.xy;
  float d = roundBox(p, box.zw, 6.0);
  float up = p.y - box.w;
  vec4 o = vec4(0.0);

  // Heat haze and smoke behind the fire.
  float halo = exp(-max(d - max(up, 0.0) * 0.35, 0.0) / 13.0) * step(0.0, d);
  float flutter = 0.82 + 0.18 * noise(vec2(time * 7.0, 3.0));
  o = over(o, vec3(1.0, 0.27, 0.02), halo * mix(0.46, 0.36, night) * min(power, 1.3) * flutter);

  vec2 sq = vec2(p.x - wind * up * 0.35, p.y) / vec2(30.0, 40.0) - vec2(0.0, time * 0.62);
  float curl = fbm3(sq * 0.7 + 9.0);
  float smoke = up < 14.0 ? 0.0 : smoothstep(0.50, 0.86, fbm(sq + curl * 1.6));
  smoke *= smoothstep(14.0, 52.0, up) * (1.0 - smoothstep(60.0, 112.0, up)) * (1.0 - smoothstep(box.z - 14.0, box.z + 22.0, abs(p.x)));
  o = over(o, mix(vec3(0.20, 0.09, 0.05), vec3(0.40, 0.33, 0.30), night), smoke * mix(0.42, 0.34, night) * min(power, 1.0));

  // A tall, dark fire at the back and a quick, bright one in front.
  // Deep inside the button they would be hidden, so skip the work there.
  if (d > -3.0) {
    float back = flame(p, 25.0, 1.15, 74.0, 4.7);
    o = over(o, ember(back * 0.62) * mix(0.90, 1.0, night), smoothstep(0.03, 0.17, back) * 0.96);
    float front = flame(p, 17.0, 1.75, 52.0, 1.3);
    o = over(o, ember(front * 0.98), smoothstep(0.06, 0.20, front));
  }

  // The button, then small flames licking up over its top edge.
  float face = 1.0 - smoothstep(-0.6, 0.6, d);
  if (face > 0.0) o = over(o, coals(p, d), face);
  if (up > -14.0 && up < 26.0) {
    float lick = flame(p + vec2(3.0, 9.0), 10.0, 1.9, 15.0, 8.9);
    float edgeOnly = smoothstep(-13.0, -1.0, up) * (1.0 - smoothstep(box.z - 6.0, box.z + 4.0, abs(p.x)));
    // They cool as they reach down, so they fade to red and not to gray.
    lick = lick * mix(0.25, 0.92, edgeOnly) - 0.10 * (1.0 - edgeOnly);
    o = over(o, ember(lick), smoothstep(0.24, 0.40, lick) * edgeOnly * (1.0 - smoothstep(14.0, 26.0, up)));
  }

  // Never end in a hard line at the edge of the canvas.
  vec2 at = gl_FragCoord.xy / ratio;
  float fade = smoothstep(0.0, 9.0, at.x) * smoothstep(0.0, 9.0, size.x - at.x) * smoothstep(0.0, 8.0, at.y) * smoothstep(0.0, 18.0, size.y - at.y);
  gl_FragColor = o * fade * smoothstep(0.0, 0.25, power);
}`;

const SPARK_COUNT = 64;
const BURST_COUNT = 70;

const SPARKS = `
precision highp float;
attribute vec4 seed;    // four random numbers
attribute float burst;  // 1 for the sparks thrown when it ignites
uniform vec2 size;
uniform float ratio;
uniform vec4 box;
uniform float time;
uniform float power;
uniform float wind;
varying float heat;
varying float alive;

vec2 path(float age, float life) {
  if (burst > 0.5) {
    float angle = mix(0.25, 2.89, seed.x);
    float speed = mix(70.0, 235.0, seed.y);
    vec2 v = vec2(cos(angle), sin(angle)) * speed;
    float drag = (1.0 - exp(-2.6 * age)) / 2.6;
    return vec2((seed.z - 0.5) * box.z * 1.7, box.w) + v * drag + vec2(0.0, -46.0 * age * age);
  }
  float x = (seed.x * 2.0 - 1.0) * (box.z + 2.0);
  float lift = mix(46.0, 118.0, seed.y) * age * (1.0 - 0.18 * age);
  float swirl = sin(age * mix(3.0, 8.0, seed.z) + seed.w * 6.28) * mix(2.0, 9.0, seed.w) * min(age * 1.6, 1.0);
  float drift = sin(age * 1.7 + seed.x * 30.0) * 6.0 * age;
  return vec2(x + swirl + drift + wind * 26.0 * age, box.w - 4.0 + lift);
}

void main() {
  float life = burst > 0.5 ? mix(0.5, 1.25, seed.w) : mix(0.7, 1.7, seed.w);
  float age = burst > 0.5 ? time : mod(time + seed.z * 9.0, life + seed.y * 1.4);
  alive = age < life ? 1.0 - age / life : 0.0;
  heat = alive;
  float twinkle = 0.75 + 0.25 * sin(time * 31.0 + seed.x * 90.0);
  float width = mix(1.5, 3.6, seed.z * seed.z) * (0.45 + 0.55 * alive) * twinkle;
  vec2 at = box.xy + path(age, life);
  gl_Position = vec4(at / size * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = alive > 0.0 ? width * 3.4 * ratio : 0.0;
  alive *= min(power, 1.0) * smoothstep(0.0, 14.0, size.y - at.y);
  if (burst < 0.5) alive *= smoothstep(14.0, 40.0, at.y - box.y - box.w);  // unseen inside the flames
}`;

const SPARK = `
precision highp float;
varying float heat;
varying float alive;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float core = 1.0 - smoothstep(0.20, 0.36, r);
  float glow = exp(-r * r * 5.0) * (1.0 - smoothstep(0.8, 1.0, r));
  vec3 c = mix(vec3(0.94, 0.22, 0.03), mix(vec3(1.0, 0.45, 0.06), vec3(1.0, 0.95, 0.66), smoothstep(0.55, 1.0, heat)), smoothstep(0.08, 0.6, heat));
  float a = clamp(core + glow * 0.45, 0.0, 1.0) * smoothstep(0.0, 0.3, alive);
  gl_FragColor = vec4(c * a, a);
}`;

function build(gl: WebGLRenderingContext, vertex: string, fragment: string): WebGLProgram | null {
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/** Flares up past full strength when lit, then settles. */
const ignition = (t: number) => (t < 0.32 ? 1.65 * (t / 0.32) ** 0.6 : 1 + 0.65 * Math.exp(-(t - 0.32) * 2.4));

/**
 * Lights a fire inside an element that is REACH bigger than its button.
 * Returns a function that puts it out, or null if this browser can't draw it.
 */
export function lightFire(host: HTMLElement, onFail: () => void): (() => void) | null {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const fire = build(gl, QUAD, FIRE);
  const sparks = build(gl, SPARKS, SPARK);
  if (!fire || !sparks) return null;
  canvas.style.cssText = 'display: block; width: 100%; height: 100%';
  host.append(canvas);

  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const seeds = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, seeds);
  const total = SPARK_COUNT + BURST_COUNT;
  const data = Array.from({ length: total }, (_, i) => [Math.random(), Math.random(), Math.random(), Math.random(), i < SPARK_COUNT ? 0 : 1]);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data.flat()), gl.STATIC_DRAW);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let sharpness = Math.min(devicePixelRatio || 1, 1.6);
  let width = 0;
  let height = 0;
  let night = 0;
  let wind = 0;
  let gust = 0;

  const measure = () => {
    width = host.clientWidth;
    height = host.clientHeight;
    canvas.width = Math.round(width * sharpness);
    canvas.height = Math.round(height * sharpness);
    const [r, g, b] = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [255, 255, 255];
    night = r + g + b < 300 ? 1 : 0;
  };

  const share = (program: WebGLProgram, time: number, power: number) => {
    gl.useProgram(program);
    const at = (name: string) => gl.getUniformLocation(program, name);
    const halfWidth = width / 2 - REACH.side;
    const halfHeight = (height - REACH.top - REACH.bottom) / 2;
    gl.uniform2f(at('size'), width, height);
    gl.uniform1f(at('ratio'), sharpness);
    gl.uniform4f(at('box'), width / 2, REACH.bottom + halfHeight, halfWidth, halfHeight);
    gl.uniform1f(at('time'), time);
    gl.uniform1f(at('power'), power);
    gl.uniform1f(at('wind'), wind);
    gl.uniform1f(at('night'), night);
  };

  const draw = (time: number, power: number) => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    share(fire, time, power);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    const corner = gl.getAttribLocation(fire, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(corner);

    share(sparks, time, power);
    gl.bindBuffer(gl.ARRAY_BUFFER, seeds);
    const seed = gl.getAttribLocation(sparks, 'seed');
    const burst = gl.getAttribLocation(sparks, 'burst');
    gl.enableVertexAttribArray(seed);
    gl.enableVertexAttribArray(burst);
    gl.vertexAttribPointer(seed, 4, gl.FLOAT, false, 20, 0);
    gl.vertexAttribPointer(burst, 1, gl.FLOAT, false, 20, 16);
    gl.drawArrays(gl.POINTS, 0, time < 1.3 ? total : SPARK_COUNT);
    gl.disableVertexAttribArray(seed);
    gl.disableVertexAttribArray(burst);
  };

  let frame = 0;
  let last = 0;
  let time = 0;
  let slow = 0;
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    const gap = last ? (now - last) / 1000 : 0.016;
    last = now;
    // Coming back to the tab carries on from where the fire was.
    time += Math.min(gap, 0.05);
    // If the device struggles, draw fewer pixels. Fire is soft enough to hide it.
    slow = gap > 0.028 && gap < 0.5 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 25 && sharpness > 0.6) {
      sharpness = Math.max(0.6, sharpness * 0.75);
      slow = 0;
      measure();
    }
    gust *= Math.exp(-gap * 2.2);
    wind += (gust + 0.22 * Math.sin(time * 0.6) - wind) * Math.min(1, gap * 5);
    draw(time, ignition(time));
  };

  // Sweeping the mouse past the flames pushes them over.
  const blow = (event: PointerEvent) => {
    const box = host.getBoundingClientRect();
    const near = event.clientX > box.left - 40 && event.clientX < box.right + 40 && event.clientY > box.top - 20 && event.clientY < box.bottom + 20;
    if (near) gust = Math.max(-1.7, Math.min(1.7, gust + event.movementX * 0.035));
  };
  const redraw = () => {
    measure();
    if (still) draw(7.3, 1);
  };
  const sizes = new ResizeObserver(redraw);
  const sight = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    last = 0;
    if (entry.isIntersecting && !still) frame = requestAnimationFrame(loop);
  });
  const themes = new MutationObserver(redraw);

  const putOut = () => {
    cancelAnimationFrame(frame);
    sizes.disconnect();
    sight.disconnect();
    removeEventListener('pointermove', blow);
    themes.disconnect();
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.remove();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
  const lost = () => {
    putOut();
    onFail();
  };

  redraw();
  sizes.observe(host);
  sight.observe(host);
  addEventListener('pointermove', blow, { passive: true });
  themes.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  canvas.addEventListener('webglcontextlost', lost);
  return putOut;
}
