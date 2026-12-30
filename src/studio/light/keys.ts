// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { film, type Pace } from "./engine";
import { springAt, SPRING_MS } from "./motion";
import { makeProgram, OXIDE, uploadRow } from "./oxide";

/*
 * The keys of a whole keyboard that wear the light, in one picture under it.
 *
 * A key is one die and keeps its pattern: when it is chosen, when it turns over,
 * and when it lets go. Each has a level that eases towards where it should be, so
 * nothing starts anew when somebody changes their mind halfway.
 *
 * What a key looks like while it wears nothing is up to the page. As soon as it
 * wears something this draws its cap as well, and the page makes its own clear.
 */

/** Numbers per key: place, words, look, cap, move. */
const STRIDE = 20;
/** Room around the keys: one that turns over comes closer. */
const MARGIN = 16;
/** Of a turn, how long the light on it takes. It is gone when the key lies. */
const FLASH = 620;
const MOST_PIXELS = 4_000_000;

const VERTEX = `
layout(location=0) in vec2 corner;
layout(location=1) in vec4 place;  // middle, size
layout(location=2) in vec4 words;  // half of what is written, corner, edge
layout(location=3) in vec4 look;   // level, only the edge, flash, its own number
layout(location=4) in vec4 cap;
layout(location=5) in vec4 move;   // lies turned, turns over, size, 1 nothing below
uniform vec2 sheet;
out vec2 at;
flat out vec4 vPlace, vWords, vLook, vCap;
flat out vec2 vMove;
void main(){
  vec2 p = (corner - .5) * (place.zw + 2.);
  float c = cos(move.y), s = sin(move.y), w = 1. - p.y * s / (place.w * 6.);
  // Its back is not upside down, or the pattern would jump when it lies again.
  at = c < 0. ? vec2(p.x, -p.y) : p;
  vec2 q = vec2(p.x, p.y * c) * move.z / w;
  c = cos(move.x); s = sin(move.x);
  q = place.xy + mat2(c, s, -s, c) * q;
  gl_Position = vec4((q / sheet * 2. - 1.) * vec2(1., -1.) * w, 0., w);
  vPlace = place; vWords = words; vLook = look; vCap = cap; vMove = vec2(move.x, move.w);
}`;

const FRAGMENT = `
in vec2 at;
flat in vec4 vPlace, vWords, vLook, vCap;
flat in vec2 vMove;
uniform vec2 origin;  // of the picture, in the window
out vec4 color;
${OXIDE}
void main(){
  vec2 half_ = vPlace.zw * .5;
  float inside = -box(at, half_, vWords.z), px = max(fwidth(inside), 1e-3);
  float body = clamp(inside / px + .5, 0., 1.);
  if (body <= 0.) discard;

  // It opens from the middle, and for the edge alone it draws back to it.
  float reach = length(at / half_) * .72, level = vLook.x, rim = vLook.y, flash = vLook.z;
  float open_ = smoothstep(reach, reach + .3, level * 1.32) * smoothstep(0., .5, level);
  float wide = mix(min(half_.x, half_.y) + 1., vWords.w, rim);
  float on = max(open_ * smoothstep(wide + .5, wide - .5, inside), flash);
  vec4 cap = vec4(vCap.rgb * vCap.a, vCap.a);
  if (on < .004) { color = cap * body; return; }

  float c = cos(vMove.x), s = sin(vMove.x);
  vec2 p = origin + vPlace.xy + mat2(c, s, -s, c) * at;
  Die die = Die(vec2(vLook.w * 97., vLook.w * 31.), at + half_, vPlace.zw, flash * (vLook.w - .5) * .5);
  float small = min(vPlace.z, vPlace.w);
  float away = max(box(at, vWords.xy + 2., 4.), 0.);
  float free = smoothstep(0., max(small * 1.6, 90.), away);
  free = max(max(free, max(rim, vMove.y)), flash * .8);
  float light;
  vec3 lit = waferAt(p, die, free, 0., 1. - rim, light);
  vec2 e = vec2(.75, 0.);
  vec2 normal = vec2(box(at + e.xy, half_, vWords.z) - box(at - e.xy, half_, vWords.z),
                     box(at + e.yx, half_, vWords.z) - box(at - e.yx, half_, vWords.z));
  normal = mat2(c, s, -s, c) * normal / max(length(normal), 1e-3);
  lit = edgeOf(lit, inside, normal, light);
  color = (cap * (1. - on) + vec4(finish(lit, p), 1.) * on) * body;
}`;

export interface KeyPlace {
  /** The middle, in pixels from the corner of what lies under the picture. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** In radians. */
  angle: number;
  radius: number;
  edge: number;
}

/** How a key should look. It gets there by itself. */
export interface KeyLook {
  wears: "nothing" | "all" | "edge";
  /** Half of what is written on it. */
  words?: { w: number; h: number };
  /** The colour of the cap, a CSS value. Without one nothing is drawn below. */
  cap?: string;
  /** And while somebody points at it. */
  capOver?: string;
  /** Milliseconds until it starts. */
  delay?: number;
  /** How long it takes, roughly. */
  ease?: number;
}

type Colour = readonly [number, number, number, number];
const CLEAR: Colour = [0, 0, 0, 0];

interface Key extends KeyPlace {
  look: KeyLook;
  level: number;
  rim: number;
  size: number;
  from: number;
  own: number;
  cap: Colour;
  capOver: Colour;
  /** While it turns over: since when, how bright, and what it was before. */
  turn?: { at: number; flash: number; was: Colour };
  isWorn: boolean;
}

const golden = 0.61803398875;

export class KeyLight {
  private readonly gl: WebGL2RenderingContext | null;
  private readonly at: (name: string) => WebGLUniformLocation | null;
  private keys: Key[] = [];
  private size = { w: 0, h: 0 };
  private data = new Float32Array(STRIDE * 64);
  private pressed: number | undefined;
  private pointed: number | undefined;
  private isClean = true;
  private isMoving = true;
  private readonly leave: () => void;
  private readonly colours = new Map<string, Colour>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    /** Which keys wear something right now. The page makes their caps clear. */
    private readonly onWear?: (index: number, isWorn: boolean) => void,
  ) {
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      depth: false,
      powerPreference: "low-power",
    });
    const program =
      gl && !gl.isContextLost() && makeProgram(gl, VERTEX, FRAGMENT);
    const places = new Map<string, WebGLUniformLocation | null>();
    this.at = (name) => {
      if (gl && program && !places.has(name)) {
        places.set(name, gl.getUniformLocation(program, name));
      }
      return places.get(name) ?? null;
    };
    this.gl = program ? gl : null;
    this.leave = () => undefined;
    if (!gl || !program) return;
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
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    for (let part = 0; part < STRIDE / 4; part++) {
      gl.enableVertexAttribArray(part + 1);
      gl.vertexAttribPointer(
        part + 1,
        4,
        gl.FLOAT,
        false,
        STRIDE * 4,
        part * 16,
      );
      gl.vertexAttribDivisor(part + 1, 1);
    }
    canvas.addEventListener("webglcontextlost", this.lost);
    canvas.dataset.drawn = "";
    this.leave = film.join({
      pace: () => this.pace(),
      draw: (now, dt, isStill) => this.draw(now, dt, isStill),
    });
  }

  /** Without a graphics chip the page shows the still film. */
  get isBroken() {
    return !this.gl || this.gl.isContextLost();
  }

  close() {
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.leave();
    // React may put it on again at once, and a lost canvas stays empty.
    window.setTimeout(() => {
      if (!this.canvas.isConnected) {
        this.gl?.getExtension("WEBGL_lose_context")?.loseContext();
      }
    });
  }

  private readonly lost = () => {
    delete this.canvas.dataset.drawn;
    this.leave();
    this.keys.forEach((key, index) => {
      if (key.isWorn) this.onWear?.(index, false);
      key.isWorn = false;
    });
  };

  /** Where the keys lie. Those that are the same ones keep how they look. */
  place(places: readonly KeyPlace[], width: number, height: number) {
    const isSame = places.length === this.keys.length;
    if (!isSame) {
      this.keys.forEach(
        ({ isWorn }, index) => isWorn && this.onWear?.(index, false),
      );
    }
    this.size = { w: width + 2 * MARGIN, h: height + 2 * MARGIN };
    Object.assign(this.canvas.style, {
      left: `${-MARGIN}px`,
      top: `${-MARGIN}px`,
      width: `${this.size.w}px`,
      height: `${this.size.h}px`,
    });
    this.keys = places.map((place, index) =>
      isSame
        ? { ...this.keys[index], ...place }
        : {
            ...place,
            look: { wears: "nothing" },
            level: 0,
            rim: 0,
            size: 1,
            from: 0,
            own: (0.5 + index * golden) % 1,
            cap: CLEAR,
            capOver: CLEAR,
            isWorn: false,
          },
    );
    this.wake();
  }

  look(index: number, look: KeyLook) {
    const key = this.keys[index];
    if (!key) return;
    const before = key.look;
    key.look = look;
    this.paint(key);
    if (before.wears === look.wears && before.cap === look.cap) return;
    if (before.wears !== look.wears) {
      key.from = performance.now() + (look.delay ?? 0);
      // Nothing was on it, so there is nothing to draw back to the edge.
      if (key.level < 0.01) key.rim = look.wears === "edge" ? 1 : 0;
    }
    this.wake();
  }

  /** It turns over. `was` is the cap that it had, on the other side. */
  turn(index: number, delay: number, flash: number, was: string) {
    const key = this.keys[index];
    if (!key) return;
    key.turn = {
      at: performance.now() + delay,
      flash,
      was: this.colour(was),
    };
    this.wake();
  }

  /** Somebody points at it. */
  over(index: number | undefined) {
    if (this.pointed === index) return;
    this.pointed = index;
    this.wake();
  }

  press(index: number | undefined) {
    if (this.pressed === index) return;
    this.pressed = index;
    this.wake();
  }

  /** The colours of the page have changed, for example with the theme. */
  forgetColours() {
    this.colours.clear();
    this.keys.forEach((key) => this.paint(key));
    this.wake();
  }

  private paint(key: Key) {
    const { cap, capOver = cap } = key.look;
    key.cap = cap ? this.colour(cap) : CLEAR;
    key.capOver = capOver ? this.colour(capOver) : CLEAR;
  }

  private wake() {
    this.isMoving = true;
    film.wake();
  }

  /** What the browser makes of a CSS colour. */
  private colour(css: string): Colour {
    const known = this.colours.get(css);
    if (known) return known;
    const probe = document.createElement("i");
    probe.style.color = css;
    (this.canvas.parentElement ?? document.body).append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    const context = Object.assign(document.createElement("canvas"), {
      width: 1,
      height: 1,
    }).getContext("2d");
    let found = CLEAR;
    if (context) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      found = [r / 255, g / 255, b / 255, a / 255];
    }
    this.colours.set(css, found);
    return found;
  }

  private pace(): Pace {
    if (this.isMoving) return "moving";
    return this.isClean ? "asleep" : "drifting";
  }

  private draw(now: number, dt: number, isStill: boolean) {
    const gl = this.gl!;
    if (gl.isContextLost()) return;
    let count = 0;
    let isMoving = false;
    if (this.data.length < this.keys.length * STRIDE) {
      this.data = new Float32Array(this.keys.length * STRIDE);
    }
    this.keys.forEach((key, index) => {
      const { look, turn } = key;
      const to = look.wears === "nothing" ? 0 : 1;
      const toRim = look.wears === "edge" ? 1 : 0;
      if (isStill) {
        key.level = to;
        key.rim = toRim;
        key.turn = undefined;
      } else if (now < key.from) {
        isMoving = true;
      } else {
        const step = 1 - Math.exp(-dt / ((look.ease ?? 90) / 1000));
        key.level += (to - key.level) * step;
        // On its way out it stays what it was.
        if (to) key.rim += (toRim - key.rim) * step;
        if (Math.abs(to - key.level) < 0.004) key.level = to;
        if (Math.abs(toRim - key.rim) < 0.004) key.rim = toRim;
        if (key.level !== to || (to && key.rim !== toRim)) isMoving = true;
      }
      const small = this.pressed === index && key.level > 0 ? 0.92 : 1;
      if (key.size !== small) {
        key.size += (small - key.size) * (1 - Math.exp(-dt / 0.045));
        if (Math.abs(small - key.size) < 0.002) key.size = small;
        else isMoving = true;
      }

      let over = 0;
      let flash = 0;
      let cap = this.pointed === index ? key.capOver : key.cap;
      if (turn && key.turn) {
        isMoving = true;
        const age = now - turn.at;
        if (age >= Math.max(SPRING_MS.die, FLASH)) key.turn = undefined;
        else {
          over = age <= 0 ? 0 : springAt("die", age) * Math.PI;
          if (Math.cos(over) >= 0 && age < SPRING_MS.die / 2) cap = turn.was;
          flash = age <= 0 ? 0 : flashAt(age / FLASH) * turn.flash;
        }
      }

      const isWorn = key.level > 0 || to > 0 || key.turn !== undefined;
      if (isWorn !== key.isWorn) {
        key.isWorn = isWorn;
        this.onWear?.(index, isWorn);
      }
      if (!isWorn) return;
      const { words } = look;
      this.data.set(
        [
          key.x + MARGIN,
          key.y + MARGIN,
          key.w,
          key.h,
          words?.w ?? 0,
          words?.h ?? 0,
          key.radius,
          key.edge,
          key.level,
          key.rim,
          flash,
          key.own,
          ...cap,
          key.angle,
          over,
          key.size,
          words ? 0 : 1,
        ],
        count++ * STRIDE,
      );
    });
    this.isMoving = isMoving;
    if (count === 0 && this.isClean) return;
    this.isClean = count === 0;

    const { w, h } = this.size;
    const scale = Math.min(film.dense, Math.sqrt(MOST_PIXELS / (w * h)));
    const [width, height] = [Math.round(w * scale), Math.round(h * scale)];
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (count === 0) return;
    const box = this.canvas.getBoundingClientRect();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    film.tell(gl, this.at, now);
    gl.uniform2f(this.at("sheet"), w, h);
    gl.uniform2f(this.at("origin"), box.left, box.top);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.data.subarray(0, count * STRIDE),
      gl.DYNAMIC_DRAW,
    );
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }
}

/** Comes fast and leaves slowly, and is at nothing on both ends. */
function flashAt(at: number): number {
  if (at >= 1) return 0;
  const up = Math.min(1, at / 0.18);
  const down = Math.min(1, (1 - at) / 0.62);
  return up * up * (3 - 2 * up) * down * down * (3 - 2 * down);
}
