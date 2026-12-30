// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { film } from "./engine";
import { makeProgram, OXIDE, uploadRow } from "./oxide";

/*
 * One large piece of the film, split by the light, as in the launch film. The
 * light runs down, the two sides move apart, and it stays in the gap. The colours
 * are the ones every button has, at the same scale and in the same place: the
 * film is one, and this only shows more of it.
 */

const FRAGMENT = `
uniform vec4 place;     // middle in the window, width, height
uniform vec4 left_;     // what is written on each side: middle, half its size
uniform vec4 right_;
uniform vec4 cut;       // gap (under 0: none), how far the light has run, slant, corner
uniform float along;    // 1: the gap lies flat, one side above the other
uniform float busy;
in vec2 at;
out vec4 color;
${OXIDE}
void main(){
  vec2 p = place.xy + at, half_ = place.zw * .5;

  // From here the gap always goes from top to bottom.
  vec2 a = along > .5 ? at.yx * vec2(1., -1.) : at, h = along > .5 ? half_.yx : half_;
  float slope = sqrt(1. + cut.z * cut.z);
  float across = (a.x - a.y * cut.z) / slope, side = sign(across);
  float down = (a.y + h.y) / (2. * h.y);
  float run = smoothstep(cut.y * 1.25, cut.y * 1.25 - .25, down);
  float gap = cut.x * .5 * run;

  float whole = box(at, half_, cut.w);
  float slit = cut.x < 0. ? -1e4 : gap - abs(across);
  // The two sides have a small corner where they meet the rim.
  vec2 meet = vec2(max(slit + 9., 0.), max(whole + 9., 0.));
  float d = max(max(whole, slit), length(meet) - 9.);
  vec2 normal = slit > whole ? vec2(-side, side * cut.z) / slope : vec2(0.);
  if (along > .5 && slit > whole) normal = vec2(-normal.y, normal.x);
  if (slit <= whole) {
    vec2 e = vec2(.75, 0.);
    normal = vec2(box(at + e.xy, half_, cut.w) - box(at - e.xy, half_, cut.w),
                  box(at + e.yx, half_, cut.w) - box(at - e.yx, half_, cut.w));
    normal /= max(length(normal), 1e-3);
  }

  float away = min(box(at - left_.xy, left_.zw, 8.), box(at - right_.xy, right_.zw, 8.));
  float free = smoothstep(-20., 170., away);
  // Around words the oxide is gone, and with it the noise.
  float bare = smoothstep(112., 6., away + (hash(floor(p / DIE)) - .5) * 60.);
  // How bright the light is here. It wanders, and runs while something is going on.
  float wave = .72 + .28 * sin(down * 3.1 - time * .7);
  wave = mix(wave, .35 + 1.1 * exp(-pow(fract(down - time * .55) - .5, 2.) * 22.), busy);
  wave *= run;

  float light;
  Die die = dieAt(p);
  vec3 c = streets(waferAt(p, die, free, bare, 1., light), die, free, light);
  float near = exp(-max(-slit, 0.) / 70.) * wave;
  c += vec3(1., .8, .56) * near * near * .3 * mix(.35, 1., free);
  c = edgeOf(c, -d, normal, light);
  c += vec3(1., .86, .68) * smoothstep(2.4, .4, -slit) * step(slit, 0.) * wave * .75 * run;

  // In the gap it is dark, and in the middle of it stands the light.
  float line = exp(-pow(across / 1.1, 2.)) + .05 * exp(-abs(across) / 4.);
  vec3 dark = vec3(.0016, .0016, .0025) + vec3(1., .87, .68) * line * wave * 1.5;
  float body = smoothstep(.5, -.5, d);
  c = mix(dark, c, body);
  float alpha = smoothstep(.5, -.5, whole);
  color = vec4(finish(c, p) * alpha, alpha);
}`;

const VERTEX = `
layout(location=0) in vec2 corner;
uniform vec4 place;
out vec2 at;
void main(){
  gl_Position = vec4(corner * 2. - 1., 0., 1.);
  at = vec2(corner.x - .5, .5 - corner.y) * place.zw;
}`;

/** Pixels at most. It is soft, and a large window has many. */
const MOST = 1_800_000;
const RUN_MS = 1100;

export interface SplitState {
  isBusy?: boolean;
  /** Where something is written. */
  sides: (Element | null)[];
  /** One piece, nothing has cut it. */
  isWhole?: boolean;
}

export function drawSplit(
  canvas: HTMLCanvasElement,
  state: SplitState,
): (() => void) | undefined {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  const program =
    gl && !gl.isContextLost() && makeProgram(gl, VERTEX, FRAGMENT);
  if (!gl || !program) return undefined;
  gl.useProgram(program);
  uploadRow(gl);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const places = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!places.has(name))
      places.set(name, gl.getUniformLocation(program, name));
    return places.get(name) ?? null;
  };
  const start = performance.now();
  let busy = 0;

  // Without the chip the still film behind it shows.
  const lost = () => {
    delete canvas.dataset.drawn;
    stop();
  };
  canvas.addEventListener("webglcontextlost", lost);
  // This is the place to play with it. A touch sends a ring through the wafer.
  const touch = ({ clientX, clientY }: PointerEvent) =>
    film.touch(clientX, clientY, 0.8);
  const piece = canvas.parentElement;
  piece?.addEventListener("pointerdown", touch);

  let isSeen = true;
  const draw = (now: number, dt: number, isStill: boolean) => {
    const box = canvas.getBoundingClientRect();
    isSeen = box.width > 0 && box.bottom >= 0 && box.top <= window.innerHeight;
    if (!isSeen) return;
    const scale = Math.min(
      film.dense,
      Math.sqrt(MOST / (box.width * box.height)),
    );
    const w = Math.round(box.width * scale);
    const h = Math.round(box.height * scale);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const middle = {
      x: box.left + box.width / 2,
      y: box.top + box.height / 2,
    };
    const run = isStill ? 1 : Math.min(1, (now - start) / RUN_MS);
    busy += ((state.isBusy ? 1 : 0) - busy) * (1 - Math.exp(-dt / 0.2));
    // One above the other where there is no room, so the gap lies flat.
    const [first, second] = state.sides;
    const isFlat =
      Boolean(first && second) &&
      second!.getBoundingClientRect().top >
        first!.getBoundingClientRect().top + 8;

    gl.viewport(0, 0, w, h);
    film.tell(gl, at, now, 1);
    gl.uniform4f(at("place"), middle.x, middle.y, box.width, box.height);
    ["left_", "right_"].forEach((name, index) => {
      const words = wordsOf(state.sides[index]);
      if (!words) gl.uniform4f(at(name), 1e5, 1e5, 0, 0);
      else {
        gl.uniform4f(
          at(name),
          (words.left + words.right) / 2 - middle.x,
          (words.top + words.bottom) / 2 - middle.y,
          (words.right - words.left) / 2,
          (words.bottom - words.top) / 2,
        );
      }
    });
    const eased = 1 - (1 - run) ** 3;
    gl.uniform4f(
      at("cut"),
      state.isWhole
        ? -1
        : (isFlat ? 14 : 22) * (0.25 + 0.75 * eased) * (1 + busy * 0.5),
      state.isWhole ? 0 : run,
      isFlat ? 0 : 0.14,
      32,
    );
    gl.uniform1f(at("along"), isFlat ? 1 : 0);
    gl.uniform1f(at("busy"), isStill ? 0 : busy);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    canvas.dataset.drawn = "";
  };
  const stop = film.join({
    pace: () =>
      (state.isBusy || busy > 0.01 || performance.now() - start < RUN_MS) &&
      isSeen
        ? "moving"
        : "drifting",
    draw,
  });
  return () => {
    canvas.removeEventListener("webglcontextlost", lost);
    piece?.removeEventListener("pointerdown", touch);
    stop();
    // React may put it on again at once, and a lost canvas stays white.
    window.setTimeout(() => {
      if (!canvas.isConnected) {
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    });
  };
}

/** What the children of a side cover together. */
function wordsOf(side: Element | null | undefined) {
  let all:
    | { left: number; top: number; right: number; bottom: number }
    | undefined;
  for (const child of side?.children ?? []) {
    const { left, top, right, bottom } = child.getBoundingClientRect();
    if (right - left === 0 || bottom - top === 0) continue;
    all = all
      ? {
          left: Math.min(all.left, left),
          top: Math.min(all.top, top),
          right: Math.max(all.right, right),
          bottom: Math.max(all.bottom, bottom),
        }
      : { left, top, right, bottom };
  }
  return all;
}
