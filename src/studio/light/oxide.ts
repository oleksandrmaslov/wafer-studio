// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

/*
 * The colours of oxide on silicon, in the order they come as it gets thicker.
 * Read from the wafer in the launch film, along a line across the fringes.
 *
 * There are two rows, for the same places. The bright one is thick oxide. The
 * deep one has the colours of the first, thinnest band: black, teal, amber,
 * magenta, violet, blue. None of them is brighter than what white words need, so
 * it lies under everything that is written.
 *
 * Everything in Studio that shines uses these two.
 */
const BRIGHT: readonly (readonly [number, string])[] = [
  [0.465, "#050f28"],
  [0.5, "#123f8f"],
  [0.54, "#2f70d4"],
  [0.58, "#639fe2"],
  [0.62, "#a2cbe9"],
  [0.66, "#d6e6e8"],
  [0.7, "#f1e6c6"],
  [0.75, "#f4b98a"],
  [0.8, "#ee97a4"],
  [0.84, "#e48fd8"],
  [0.88, "#b684e2"],
  [0.92, "#6469d8"],
  [0.955, "#1f60bd"],
  [0.985, "#0a2a60"],
  [1, "#050f28"],
];
const DEEP: readonly (readonly [number, string])[] = [
  [0.465, "#050b1c"],
  [0.5, "#0f3282"],
  [0.54, "#1a4fb2"],
  [0.58, "#164a86"],
  [0.62, "#10394c"],
  [0.655, "#0e1a20"],
  [0.7, "#5c3a18"],
  [0.75, "#a3541c"],
  [0.8, "#b4405a"],
  [0.84, "#a93b93"],
  [0.88, "#7b45bd"],
  [0.92, "#4548bf"],
  [0.955, "#1a49a2"],
  [0.985, "#0a245a"],
  [1, "#050b1c"],
];
/** Where both start. From 1 they go on from here again. */
const TURN = BRIGHT[0][0];
const STEPS = 256;
/** How many can run through it at the same time. */
export const RINGS = 6;
/** One die of the wafer, in pixels. */
const DIE = [116, 82] as const;

/** Both as two lines of pixels, for the graphics chip. */
export function oxideRows(): Uint8Array {
  const part = (hex: string, index: number) =>
    parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
  const out = new Uint8Array(STEPS * 4 * 2);
  [BRIGHT, DEEP].forEach((stops, line) => {
    for (let step = 0; step < STEPS; step++) {
      const at = TURN + (step / (STEPS - 1)) * (1 - TURN);
      const next = Math.max(
        1,
        stops.findIndex(([stop]) => stop >= at - 1e-9),
      );
      const [from, a] = stops[next - 1];
      const [to, b] = stops[next];
      const mix = (at - from) / (to - from);
      const place = (line * STEPS + step) * 4;
      for (let index = 0; index < 3; index++) {
        // Mixed as light, so that no colour in between turns to mud.
        const left = (part(a, index) / 255) ** 2.2;
        const right = (part(b, index) / 255) ** 2.2;
        out[place + index] = Math.round(
          (left + (right - left) * mix) ** (1 / 2.2) * 255,
        );
      }
      out[place + 3] = 255;
    }
  });
  return out;
}

export function uploadRow(gl: WebGL2RenderingContext) {
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    STEPS,
    2,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    oxideRows(),
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

/**
 * The wafer, the same for every shader. There is one of it, as large as the
 * window, and whatever wears it is a hole through which it shows. So two buttons
 * next to each other show two pieces of one picture.
 *
 * It is built the way the one in the launch film is, from the bottom up:
 *
 *   marble    the oxide on all of it, folded into itself like oil on water
 *   Die       the piece you look at. Each lies a little differently, so the
 *             colour jumps from one to the next, and a touch makes them turn
 *   planAt    what is built on a die. All dies have the same plan, as on a real
 *             wafer: memory in even tiles, logic between it, a few bright pads
 *   waferAt   all of it together, and what the light does to it
 *   edgeOf    the lit side of a die
 *
 * Under words the oxide is the deep one, and where a lot is written it is gone:
 * there the silicon is bare and only single blocks catch the light.
 */
export const OXIDE = `
uniform sampler2D row;
uniform float time;
uniform vec2 tilt;
uniform float turn;
uniform vec2 view;            // the window
uniform vec4 rings[${RINGS}]; // x, y, age in seconds, strength
uniform int ringCount;
uniform float lively;         // 1 on the first screen, less where people work
const float TURN = ${TURN};
const vec2 DIE = vec2(${DIE[0]}., ${DIE[1]}.);
vec3 toLight(vec3 c){ return pow(c, vec3(2.2)); }
vec3 toScreen(vec3 c){ return pow(max(c, 0.), vec3(1. / 2.2)); }
float bright(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
/* 'line' is 0 for the bright row and 1 for the deep one. */
vec3 oxide(float t, float line){
  t = mod(t - TURN, 1. - TURN) / (1. - TURN);
  return toLight(texture(row, vec2((t * ${STEPS - 1}. + .5) / ${STEPS}., .25 + line * .5)).rgb);
}
float hash(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec2 hash2(vec2 p){ return vec2(hash(p + 3.1), hash(p.yx + 17.7)); }
float box(vec2 p, vec2 half_, float r){
  vec2 d = abs(p) - half_ + r;
  return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r;
}

/* A ring runs out from where you touched it. It pushes the oxide and lights it. */
vec3 ringsAt(vec2 p){
  vec3 all = vec3(0.);
  for (int i = 0; i < ${RINGS}; i++) {
    if (i >= ringCount) break;
    vec4 r = rings[i];
    vec2 d = p - r.xy; float l = length(d) + 1e-3, w = 60. + r.z * 220.;
    float front = exp(-pow((l - r.z * 1100.) / w, 2.)) * exp(-r.z * 2.6) * r.w;
    all += vec3(d / l * front * 24., front);
  }
  return all;
}

/* The oxide. Bent again and again by itself, so its bands fold, run close
   together in one place and lie wide apart in another. */
float marble(vec2 p){
  vec2 q = p / 330. + vec2(turn * .9, turn * -.4) + tilt * .2;
  float slow = time * .04;
  for (float i = 1.; i < 5.5; i++) {
    q += vec2(.78, .6) / i * sin(i * q.yx * vec2(1.25, 1.6) + vec2(slow * (1.2 + i * .3), 1.9 - slow) + i * 1.7);
  }
  return .46 * sin(q.x * 1.35 + q.y * .7) + .3 * cos(q.y * 1.9 - q.x * .6) + p.x / 2600.
       + time * .011 + turn * .37 + tilt.x * .16 + tilt.y * .22;
}

/* The light of it: warm, soft, across the window, and it follows the pointer. */
float lightAt(vec2 p){
  float d = (p.x - view.x * (.5 + tilt.x * .7)) + (p.y - view.y * (.5 + tilt.y * .7)) * .34;
  return exp(-d * d / (2. * 260. * 260.));
}

struct Die {
  vec2 id;     // which one
  vec2 u;      // where on it, in pixels from its corner
  vec2 size;
  float turned; // how far this one is on its way over
};

/* The one that lies here on the wafer. */
Die dieAt(vec2 p){
  vec2 cell = p / DIE, id = floor(cell);
  return Die(id, (cell - id) * DIE, DIE, 0.);
}

struct Plan {
  float own;    // a number for the block, from 0 to 1
  float inside; // to its nearest side, in pixels
  vec2 at;      // in the block, in pixels from its middle
  vec2 half_;
};

/* Cut in two, and again. Where it is cut comes from the numbers of the cut
   before, so every die has the same plan and no two blocks are alike. */
Plan planAt(vec2 u, vec2 size, int cuts){
  vec2 lo = vec2(0.), hi = size; float seed = 5.31;
  for (int i = 0; i < 8; i++) {
    if (i >= cuts) break;
    vec2 s = hi - lo;
    float where = hash(vec2(seed, 2.7)), more = hash(vec2(seed, 9.1));
    // A large block now and then, or it looks like a fence.
    if (i > cuts - 4 && more > .84) break;
    where = i > 3 && more > .2 ? .5 : mix(.32, .68, where);
    bool isWide = s.x > s.y * (.85 + .4 * more);
    float cut = isWide ? lo.x + s.x * where : lo.y + s.y * where;
    bool isSecond = (isWide ? u.x : u.y) > cut;
    if (isWide) { if (isSecond) lo.x = cut; else hi.x = cut; }
    else { if (isSecond) lo.y = cut; else hi.y = cut; }
    seed = fract(seed * 1.618 + (isSecond ? .371 : .117)) * 9.7 + 1.;
  }
  vec2 half_ = (hi - lo) * .5, at = u - (lo + hi) * .5, d = half_ - abs(at);
  return Plan(hash(vec2(seed, 4.4)), min(d.x, d.y), at, half_);
}

/* 'free' is 1 where nothing is written and 0 right under words, 'bare' is how
   much of the oxide is gone, 'fine' how much of the plan shows. */
vec3 waferAt(vec2 p, Die die, float free, float bare, float fine, out float light){
  vec3 ring = ringsAt(p);
  light = lightAt(p);
  vec2 lie = hash2(die.id) - .5, on = die.u / die.size - .5;
  // A few are on their way over, each in its own time.
  float over = die.turned + smoothstep(.93, 1., sin(time * .21 + lie.x * 40.)) * .5 * lively
             + ring.z * (.35 + lie.y * .5);
  float t = marble(p - ring.xy) + over
          + (lie.x * .1 + dot(on, lie) * .2 + dot(tilt, lie) * .5) * fine;

  float small = min(die.size.x, die.size.y);
  Plan plan = planAt(die.u, die.size, small > 70. ? 8 : small > 34. ? 5 : 3);
  bool isPad = plan.own > .9, isLogic = plan.own < .3;
  // The oxide lies thicker on what is built higher.
  t += (plan.own - .5) * .06 * fine;

  float lines = 0.;
  if (isLogic) lines = -.2 * step(.5, hash(floor(plan.at / 1.5) + plan.own));
  else {
    // Rows of memory, and the gap where they are read.
    vec2 r = plan.half_.x > plan.half_.y ? plan.at.xy : plan.at.yx;
    lines = -.14 * step(.5, fract(r.x / 2.)) - .34 * smoothstep(.9, .3, abs(r.y));
  }
  float tone = (isLogic ? .66 : isPad ? 1.3 : 1.06) + lines;
  tone *= mix(.5, 1., smoothstep(.2, .9, plan.inside));
  // White words need 4.5 to 1, and the deep row is made for that: only darker here.
  tone = min(tone, mix(1., 2., free));
  float shown = fine * mix(.34, 1., free);

  vec3 thick = pow(oxide(t, 0.), vec3(1.12)) * (.84 + light * .4);
  vec3 c = mix(oxide(t, 1.), thick, free * free);
  c *= mix(1., tone, shown);
  // Only single blocks of bare silicon catch it: blue, violet, now and then amber.
  float spark = pow(hash(vec2(plan.own * 7., die.id.x + die.id.y * 3.1)), 14.);
  vec3 cold = mix(vec3(.16, .2, .8), vec3(.8, .46, .2), step(.95, fract(plan.own * 13.)));
  vec3 naked = vec3(.0032, .0032, .006) + vec3(.1, .13, .42) * tone * (.014 + light * .02)
             + cold * tone * spark * (.12 + light * .5) * mix(.4, 1., free);
  c = mix(c, naked, bare);
  return c + vec3(1., .84, .62) * (light * .02 + min(ring.z, 1.) * .22) * free;
}

/* The street between two dies, and the line of metal that runs around each. */
vec3 streets(vec3 c, Die die, float free, float light){
  vec2 rim = min(die.u, die.size - die.u);
  float street = min(rim.x, rim.y);
  float guard = box(die.u - die.size * .5, die.size * .5 - 5.5, 3.);
  // It steps aside in one corner, there the number of the die is written.
  vec2 corner = die.u - vec2(die.size.x - 5.5, 5.5);
  guard = max(guard, 9. - length(corner));
  float metal = smoothstep(.8, .2, abs(guard));
  c = mix(c, c * .55 + vec3(.9, .72, .5) * (.05 + light * .16), metal * .75 * mix(.35, 1., free));
  return c * mix(1., mix(.1, 1., smoothstep(.6, 1.7, street)), mix(.55, 1., free));
}

/* A die is flat, and its side is thin. 'inside' is the way to the rim in pixels,
   'normal' looks out of it. What faces the light catches it. */
vec3 edgeOf(vec3 c, float inside, vec2 normal, float light){
  float lit = smoothstep(-.35, 1., dot(normal, normalize(vec2(-.35, -1.))));
  float line = smoothstep(1.6, .7, inside);
  c *= 1. - line * .45 * (1. - lit);
  return mix(c, vec3(1., .88, .72), line * lit * (.34 + .3 * light));
}
vec3 finish(vec3 c, vec2 p){
  return toScreen(c) + (hash(p) - .5) / 160.;
}`;

export function makeProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
): WebGLProgram | null {
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(
      shader,
      `#version 300 es\nprecision highp float;\n${source}`,
    );
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  if (import.meta.env.DEV) {
    for (const shader of gl.getAttachedShaders(program) ?? []) {
      console.warn(gl.getShaderInfoLog(shader));
    }
  }
  return null;
}
