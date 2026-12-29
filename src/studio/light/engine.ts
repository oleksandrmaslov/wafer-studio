// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { makeProgram, OXIDE, RINGS, uploadRow } from "./oxide";

/*
 * The living wafer: the accent of Studio, as in the launch film. What it is made
 * of stands in oxide.ts.
 *
 * There is one of it, as large as the window. It flows slowly, follows the
 * pointer like a wafer you tilt, moves on with every layer, and a touch sends a
 * ring through it that turns the dies on its way.
 *
 * A key that wears it is one die. Everything else is a window onto the wafer.
 * Both have a side that catches the light. Under words the colour is deep enough
 * for white.
 *
 * Everything that wears it is drawn in one go into one picture, and each takes
 * its piece. Nothing runs while nothing wears it, or while the window is hidden.
 */

/** Pixels of the film for one on screen, at most. It is soft anyway. */
const MOST_DENSE = 2;
/** Of one piece, in pixels. A larger one is drawn coarser. */
const MOST_PIXELS = 160_000;
const SHEET = 1024;
/** Numbers per piece: slot, place, words, look. */
const STRIDE = 16;

const VERTEX = `
layout(location=0) in vec2 corner;
layout(location=1) in vec4 slot;
layout(location=2) in vec4 place;
layout(location=3) in vec4 words;
layout(location=4) in vec4 look;
uniform vec2 sheet;
out vec2 at;
flat out vec4 vPlace, vWords, vLook;
void main(){
  vec2 px = slot.xy + corner * slot.zw;
  gl_Position = vec4(px / sheet * 2. - 1., 0., 1.);
  gl_Position.y = -gl_Position.y;
  at = (corner - .5) * place.zw;
  vPlace = place; vWords = words; vLook = look;
}`;

const FRAGMENT = `
in vec2 at;
flat in vec4 vPlace;  // middle in the window, width, height
flat in vec4 vWords;  // middle, half width, half height. Nothing written: 0
flat in vec4 vLook;   // corner, turned by, how far over, 1 free + 2 a key + 4 only a rim
out vec4 color;
${OXIDE}
void main(){
  float c = cos(vLook.y), s = sin(vLook.y);
  vec2 p = vPlace.xy + mat2(c, s, -s, c) * at;
  bool isFree = mod(vLook.w, 2.) > .5, isKey = mod(vLook.w, 4.) > 1.5, isPlain = vLook.w > 3.5;

  // A key is one die. Everything else is a window onto the wafer.
  Die die = dieAt(p);
  if (isKey) die = Die(floor(vPlace.xy / 24.), at + vPlace.zw * .5, vPlace.zw, 0.);
  die.turned = vLook.z;

  float small = min(vPlace.z, vPlace.w), free = 1.;
  if (!isFree) {
    float away = max(box(at - vWords.xy, vWords.zw + 2., 4.), 0.);
    free = smoothstep(0., max(small * 1.6, 90.), away);
  }
  float light;
  vec3 film = waferAt(p, die, free, 0., isPlain ? 0. : 1., light);
  if (!isKey && !isPlain) film = streets(film, die, free, light);

  vec2 half_ = vPlace.zw * .5, e = vec2(.75, 0.);
  float d = box(at, half_, vLook.x);
  vec2 normal = vec2(box(at + e.xy, half_, vLook.x) - box(at - e.xy, half_, vLook.x),
                     box(at + e.yx, half_, vLook.x) - box(at - e.yx, half_, vLook.x));
  normal = mat2(c, s, -s, c) * normal / max(length(normal), 1e-3);
  color = vec4(finish(edgeOf(film, -d, normal, light), p), 1.);
}`;

export interface WearOptions {
  /** Where it says something, in CSS pixels from the middle of the canvas. */
  words?: () => Words | undefined;
  /** Nothing is written on it. */
  isFree?: boolean;
  /** Only the rim shows, and what is built on a die is too fine for that. */
  isRim?: boolean;
  /** A die shifts the colour, each by its own amount. */
  isDie?: boolean;
}

export interface Words {
  x: number;
  y: number;
  /** Half of it. */
  w: number;
  h: number;
}

interface Wearer extends WearOptions {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  since: number;
  /** Each die has its own thickness. */
  own: number;
  /** A key of the board or a small one in a list. */
  isKey: boolean;
  size?: { w: number; h: number; radius: number; angle: number; words?: Words };
  measured: number;
}

interface Ring {
  x: number;
  y: number;
  at: number;
  strength: number;
}

interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Draws a piece of the film by itself, at the same moment as all the others. */
export type Guest = (now: number, dt: number, isStill: boolean) => void;

class Engine {
  private wearers = new Map<HTMLCanvasElement, Wearer>();
  private guests = new Set<Guest>();
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private places = new Map<string, WebGLUniformLocation | null>();
  private sheet?: HTMLCanvasElement;
  private data = new Float32Array(STRIDE * 64);
  private frame = 0;
  private last = 0;
  private time = 40 + Math.random() * 60;
  private rings: Ring[] = [];
  private pointer = { x: 0, y: 0 };
  private tilt = { x: 0, y: 0, vx: 0, vy: 0 };
  private turn = { x: 0, to: 0 };
  private broken = false;
  private still = false;
  /** Somebody has just put it on and must not wait. */
  private fresh = false;

  wear(canvas: HTMLCanvasElement, options: WearOptions = {}): () => void {
    // Until it is drawn it is clear, and the still film behind it shows.
    const context = canvas.getContext("2d");
    if (context) {
      this.wearers.set(canvas, {
        ...options,
        canvas,
        context,
        since: performance.now(),
        own: Math.random(),
        isKey: canvas.closest("[data-key], .cap") !== null,
        measured: 0,
      });
    }
    this.fresh = true;
    this.start();
    return () => {
      this.wearers.delete(canvas);
    };
  }

  join(guest: Guest): () => void {
    this.guests.add(guest);
    this.fresh = true;
    this.start();
    return () => this.guests.delete(guest);
  }

  /** A ring runs through the film from here. */
  touch(x: number, y: number, strength = 1) {
    if (this.still) return;
    this.rings.push({ x, y, at: performance.now(), strength });
    if (this.rings.length > RINGS) this.rings.shift();
    this.start();
  }

  /** Every layer lies on its own part of the film. */
  open(layer: number) {
    this.turn.to = layer;
    this.start();
  }

  private start() {
    if (this.frame || this.broken || typeof window === "undefined") return;
    if (!this.gl && !this.prepare()) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.step);
  }

  private prepare(): boolean {
    const sheet = document.createElement("canvas");
    sheet.width = SHEET;
    sheet.height = 128;
    const gl = sheet.getContext("webgl2", {
      antialias: false,
      depth: false,
      alpha: false,
      powerPreference: "low-power",
    });
    if (!gl || !this.setUp(gl)) {
      this.giveUp();
      return false;
    }
    // The chip was needed elsewhere, or went to sleep. The still film behind the
    // canvases takes over until it is back.
    sheet.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.giveUp();
    });
    sheet.addEventListener("webglcontextrestored", () => {
      if (!this.setUp(gl)) return;
      this.broken = false;
      this.wearers.forEach(({ canvas }) => (canvas.hidden = false));
      this.start();
    });
    this.gl = gl;
    this.sheet = sheet;
    this.listen();
    return true;
  }

  private setUp(gl: WebGL2RenderingContext): boolean {
    const program = makeProgram(gl, VERTEX, FRAGMENT);
    if (!program) return false;
    this.program = program;
    this.places.clear();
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
    for (let part = 0; part < 4; part++) {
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
    return true;
  }

  private listen() {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.still = calm.matches;
    calm.addEventListener("change", () => {
      this.still = calm.matches;
      this.start();
    });
    window.addEventListener(
      "pointermove",
      (event) => {
        this.pointer.x = event.clientX / window.innerWidth - 0.5;
        this.pointer.y = event.clientY / window.innerHeight - 0.5;
      },
      { passive: true },
    );
    document.addEventListener("visibilitychange", () => this.start());
    window.addEventListener("resize", () => this.start());
  }

  private giveUp() {
    this.broken = true;
    this.wearers.forEach(({ canvas }) => (canvas.hidden = true));
  }

  private step = (now: number) => {
    this.frame = 0;
    if (this.wearers.size + this.guests.size === 0) return;
    if (document.hidden || !this.gl || this.broken) return;
    this.frame = requestAnimationFrame(this.step);
    const since = this.last ? now - this.last : 33;
    this.rings = this.rings.filter(({ at }) => now - at < 1600);
    const turning = [...this.wearers.values()].some(
      ({ isDie, since: start }) => isDie && now - start < 1500,
    );
    const moves =
      turning ||
      this.rings.length > 0 ||
      Math.abs(this.turn.to - this.turn.x) > 0.01 ||
      Math.abs(this.tilt.vx) + Math.abs(this.tilt.vy) > 0.02;
    // Calm at rest: thirty pictures a second are plenty for a slow drift.
    if (!moves && !this.fresh && since < 30) return;
    this.fresh = false;
    this.last = now;
    const dt = Math.min(0.05, since / 1000);

    if (!this.still) {
      this.time += dt;
      const pull = (axis: "x" | "y") => {
        const v = axis === "x" ? "vx" : "vy";
        const to = this.pointer[axis] * 1.2;
        this.tilt[v] += (26 * (to - this.tilt[axis]) - 9.7 * this.tilt[v]) * dt;
        this.tilt[axis] += this.tilt[v] * dt;
      };
      pull("x");
      pull("y");
    }
    this.turn.x += (this.turn.to - this.turn.x) * (1 - Math.exp(-dt / 0.16));
    this.draw(now);
    for (const guest of this.guests) guest(now, dt, this.still);
    if (this.still) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      // Words may still come or go. Look again, without moving anything.
      window.setTimeout(() => this.start(), 400);
    }
  };

  /** Size, corners and words change rarely, and reading them costs layout. */
  private measure(wearer: Wearer, now: number) {
    const { canvas } = wearer;
    const w = canvas.offsetWidth;
    const h = canvas.offsetHeight;
    const { size } = wearer;
    if (size && size.w === w && size.h === h && now - wearer.measured < 120) {
      return size;
    }
    wearer.measured = now;
    const style = getComputedStyle(canvas.parentElement ?? canvas);
    let angle = 0;
    for (
      let element = canvas.parentElement, up = 0;
      element && up < 5;
      element = element.parentElement, up++
    ) {
      const { rotate } = getComputedStyle(element);
      if (rotate !== "none") angle += parseFloat(rotate) || 0;
    }
    wearer.size = {
      w,
      h,
      radius: Math.min(
        parseFloat(style.borderTopLeftRadius) || 0,
        h / 2,
        w / 2,
      ),
      angle: (angle * Math.PI) / 180,
      words:
        wearer.isFree || wearer.isRim || wearer.isDie
          ? undefined
          : wearer.words?.(),
    };
    return wearer.size;
  }

  /** Where the film is right now, for every shader that draws a piece of it. */
  tell(
    gl: WebGL2RenderingContext,
    at: (name: string) => WebGLUniformLocation | null,
    now: number,
  ) {
    gl.uniform1f(at("time"), this.time);
    gl.uniform2f(at("tilt"), this.tilt.x, this.tilt.y);
    gl.uniform1f(at("turn"), this.turn.x);
    gl.uniform2f(at("view"), window.innerWidth, window.innerHeight);
    const rings = new Float32Array(RINGS * 4);
    this.rings.forEach(({ x, y, at: start, strength }, index) =>
      rings.set([x, y, (now - start) / 1000, strength], index * 4),
    );
    gl.uniform4fv(at("rings"), rings);
  }

  private draw(now: number) {
    const gl = this.gl!;
    const sheet = this.sheet!;
    const dense = Math.min(MOST_DENSE, window.devicePixelRatio || 1);

    // Reading first, writing after it: one layout for all of them.
    const pieces: { wearer: Wearer; spot: Spot; values: number[] }[] = [];
    let x = 0;
    let y = 0;
    let row = 0;
    for (const wearer of this.wearers.values()) {
      const box = wearer.canvas.getBoundingClientRect();
      if (
        box.width === 0 ||
        box.bottom < 0 ||
        box.top > window.innerHeight ||
        box.right < 0 ||
        box.left > window.innerWidth
      ) {
        continue;
      }
      const size = this.measure(wearer, now);
      if (size.w === 0 || size.h === 0) continue;
      const scale = Math.min(
        dense,
        Math.sqrt(MOST_PIXELS / (size.w * size.h)),
        SHEET / size.w,
      );
      const w = Math.max(4, Math.round(size.w * scale));
      const h = Math.max(4, Math.round(size.h * scale));
      if (x + w > SHEET) {
        x = 0;
        y += row;
        row = 0;
      }
      const age = (now - wearer.since) / 1000;
      const phase = wearer.isDie
        ? this.still
          ? 0
          : (wearer.own - 0.5) * 0.5 + Math.min(age, 1.5) * 0.9
        : 0;
      const { words } = size;
      pieces.push({
        wearer,
        spot: { x, y, w, h },
        values: [
          x,
          y,
          w,
          h,
          box.left + box.width / 2,
          box.top + box.height / 2,
          size.w,
          size.h,
          words?.x ?? 0,
          words?.y ?? 0,
          words?.w ?? 0,
          words?.h ?? 0,
          size.radius,
          size.angle,
          phase,
          (wearer.isFree || wearer.isRim || wearer.isDie ? 1 : 0) +
            (wearer.isKey ? 2 : 0) +
            (wearer.isRim ? 4 : 0),
        ],
      });
      x += w;
      row = Math.max(row, h);
    }
    if (pieces.length === 0) return;

    const height = Math.max(128, Math.ceil((y + row) / 128) * 128);
    if (sheet.height < height) sheet.height = height;
    if (this.data.length < pieces.length * STRIDE) {
      this.data = new Float32Array(pieces.length * STRIDE * 2);
    }
    pieces.forEach(({ values }, index) =>
      this.data.set(values, index * STRIDE),
    );

    gl.viewport(0, 0, sheet.width, sheet.height);
    const at = (name: string) => {
      let place = this.places.get(name);
      if (place === undefined) {
        place = gl.getUniformLocation(this.program!, name);
        this.places.set(name, place);
      }
      return place;
    };
    gl.uniform2f(at("sheet"), sheet.width, sheet.height);
    this.tell(gl, at, now);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.data.subarray(0, pieces.length * STRIDE),
      gl.DYNAMIC_DRAW,
    );
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, pieces.length);

    for (const { wearer, spot } of pieces) {
      const { canvas, context } = wearer;
      if (canvas.width !== spot.w || canvas.height !== spot.h) {
        canvas.width = spot.w;
        canvas.height = spot.h;
      }
      context.drawImage(
        sheet,
        spot.x,
        spot.y,
        spot.w,
        spot.h,
        0,
        0,
        spot.w,
        spot.h,
      );
    }
  }
}

export const film = new Engine();
