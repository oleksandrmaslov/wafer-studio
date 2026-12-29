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
 * The film, the same for every shader. There is one of it, as large as the
 * window, and whatever wears it is a hole through which it shows. So two buttons
 * next to each other show two pieces of one picture.
 *
 *   filmAt    how thick it is at this place of the window
 *   shine     its colour, and what the light does to it
 *   edgeOf    the lit side of a die
 */
export const OXIDE = `
uniform sampler2D row;
uniform float time;
uniform vec2 tilt;
uniform float turn;
uniform vec2 view;            // the window
uniform vec4 rings[${RINGS}]; // x, y, age in seconds, strength
const float TURN = ${TURN};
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
float box(vec2 p, vec2 half_, float r){
  vec2 d = abs(p) - half_ + r;
  return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r;
}
/* Slow and folded into itself, from -1 to 1. */
float flow(vec2 q){
  float a = sin(q.x * 1.1 + 1.3 * sin(q.y * 1.3 + .4 + time * .13) + time * .08);
  float b = cos(q.y * 1.4 - 1.1 * sin(q.x * 1.2 + 2.1 - time * .1));
  return sin((q.x + a * .7) * 1.3 + (q.y + b * .6) * 1.1 + .7 + time * .11) * .6
       + cos((q.x - b * .5) * .8 - (q.y + a * .5) * 1.6 + 1.9 - time * .07) * .4;
}
/* Long bands that sweep over everything, bent a little. The ring is x, its light y. */
float filmAt(vec2 p, out float glow){
  glow = 0.;
  vec2 push = vec2(0.); float lift = 0.;
  for (int i = 0; i < ${RINGS}; i++) {
    vec4 r = rings[i]; if (r.w <= 0.) continue;
    vec2 d = p - r.xy; float l = length(d) + 1e-3, w = 60. + r.z * 220.;
    float front = exp(-pow((l - r.z * 1100.) / w, 2.)) * exp(-r.z * 2.6) * r.w;
    push += d / l * front * 24.; lift += front * .16; glow += front;
  }
  vec2 q = p - push;
  float sweep = length(q - vec2(-view.x * .35, -view.y * 1.1)) / 680.;
  return sweep + .2 * flow(q / 210. + tilt * .8) + tilt.x * .22 + tilt.y * .3
       + turn * .37 + time * .014 + lift;
}
/* The light of the film: warm, soft, across the window, and it follows the pointer. */
float lightAt(vec2 p){
  float d = (p.x - view.x * (.5 + tilt.x * .7)) + (p.y - view.y * (.5 + tilt.y * .7)) * .34;
  return exp(-d * d / (2. * 260. * 260.));
}
/* 'free' is 1 where nothing is written, and 0 right under words. */
vec3 shine(float t, float free, float light, float glow){
  vec3 c = mix(oxide(t, 1.), pow(oxide(t, 0.), vec3(1.15)) * (.8 + light * .35), free * free);
  return c + vec3(1., .84, .62) * (light * .03 + min(glow, 1.) * .22) * free;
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
