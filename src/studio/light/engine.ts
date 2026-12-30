// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { makeProgram, OXIDE, RINGS, uploadRow } from "./oxide";

/*
 * The living wafer: the accent of Studio, as in the launch film. What it is made
 * of stands in oxide.ts.
 *
 * There is one of it, as large as the window. It flows slowly and follows the
 * pointer a little, like a wafer you tilt. Where people work it stays calm: only
 * what changes is lit, and nothing next to it answers.
 *
 * A key that wears it is one die. Everything else is a window onto the wafer.
 * Both have a side that catches the light. Under words the colour is deep enough
 * for white.
 *
 * Single pieces, a button or a tab, are drawn in one go into one picture, and each
 * takes its own. What has many of them draws for itself, see keys.ts, and joins in
 * at the same moment.
 *
 * It costs nothing when nobody looks: it stops when nothing wears it, while the
 * window is hidden, and when nobody has touched anything for a while. A machine
 * that cannot keep up gets a coarser picture while things move.
 */

/** Pixels of the film for one on screen, at most. It is soft anyway. */
const MOST_DENSE = 2;
const LEAST_DENSE = 0.75;
/** A picture that takes longer than this is late, in milliseconds. */
const LATE = 23;
/** Without anybody there it stops after this long. */
const NAP = 30_000;
/** How much of it answers where people work. The large one on the first screen: 1. */
const CALM = 0.3;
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

/** Nothing to draw, a slow drift, or something that has to run smoothly. */
export type Pace = "asleep" | "drifting" | "moving";

/** Draws a piece of the film by itself, at the same moment as all the others. */
export interface Guest {
  pace: () => Pace;
  draw: (now: number, dt: number, isStill: boolean) => void;
}

class Engine {
  private wearers = new Map<HTMLCanvasElement, Wearer>();
  private guests = new Set<Guest>();
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private places = new Map<string, WebGLUniformLocation | null>();
  private sheet?: HTMLCanvasElement | OffscreenCanvas;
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
  /** When somebody was here last. */
  private seen = 0;
  /** 1, and less for a machine that cannot keep up while things move. */
  private quality = 1;
  private late = 0;
  private inTime = 0;
  private isMoving = false;
  private hasListened = false;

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
    this.wake();
    return () => this.guests.delete(guest);
  }

  /** Something has changed that a guest draws. */
  wake() {
    this.fresh = true;
    this.start();
  }

  /** Pixels for one on screen, right now. */
  get dense() {
    return Math.max(
      LEAST_DENSE,
      Math.min(MOST_DENSE, window.devicePixelRatio || 1) * this.quality,
    );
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
    if (this.frame || typeof window === "undefined") return;
    this.listen();
    this.seen = performance.now();
    this.last = 0;
    this.frame = requestAnimationFrame(this.step);
  }

  private prepare() {
    const wanted: WebGLContextAttributes = {
      antialias: false,
      depth: false,
      alpha: false,
      powerPreference: "low-power",
    };
    // One that is not on the page hands over its picture without a copy.
    const made: {
      sheet: HTMLCanvasElement | OffscreenCanvas;
      gl: WebGL2RenderingContext | null;
    }[] = [];
    if (typeof OffscreenCanvas !== "undefined") {
      const outside = new OffscreenCanvas(SHEET, 128);
      const gl = outside.getContext("webgl2", wanted);
      made.push({ sheet: outside, gl: gl as WebGL2RenderingContext | null });
    }
    if (!made[0]?.gl) {
      const inside = document.createElement("canvas");
      Object.assign(inside, { width: SHEET, height: 128 });
      made.unshift({ sheet: inside, gl: inside.getContext("webgl2", wanted) });
    }
    const [{ sheet, gl }] = made;
    if (!gl || !this.setUp(gl)) {
      this.giveUp();
      return;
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
    if (this.hasListened) return;
    this.hasListened = true;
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
        this.here();
      },
      { passive: true },
    );
    for (const what of ["keydown", "pointerdown", "wheel"]) {
      window.addEventListener(what, () => this.here(), {
        capture: true,
        passive: true,
      });
    }
    document.addEventListener("visibilitychange", () => this.start());
    window.addEventListener("resize", () => this.start());
  }

  /** Somebody is there. */
  private here() {
    this.seen = performance.now();
    this.start();
  }

  private giveUp() {
    this.broken = true;
    this.wearers.forEach(({ canvas }) => (canvas.hidden = true));
  }

  private step = (now: number) => {
    this.frame = 0;
    if (document.hidden) return;
    if (this.wearers.size > 0 && !this.gl && !this.broken) this.prepare();
    const paces = [...this.guests].map((guest) => guest.pace());
    const canDraw = this.gl !== null && !this.broken;
    if (
      (this.wearers.size === 0 || !canDraw) &&
      paces.every((pace) => pace === "asleep") &&
      !this.fresh
    ) {
      return;
    }
    const since = this.last ? now - this.last : 33;
    this.rings = this.rings.filter(({ at }) => now - at < 1600);
    const turning = [...this.wearers.values()].some(
      ({ isDie, since: start }) => isDie && now - start < 1500,
    );
    const moves =
      turning ||
      this.rings.length > 0 ||
      paces.includes("moving") ||
      Math.abs(this.turn.to - this.turn.x) > 0.01;
    // It drifts so slowly that nobody sees it stop, and it goes on from there.
    if (!moves && !this.fresh && now - this.seen > NAP) return;
    this.frame = requestAnimationFrame(this.step);
    // Calm at rest: thirty pictures a second are plenty for a slow drift.
    if (!moves && !this.fresh && since < 30) return;
    this.keepUp(moves, since);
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
    if (canDraw) this.draw(now);
    for (const guest of this.guests) guest.draw(now, dt, this.still);
    if (this.still) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      // Words may still come or go. Look again, without moving anything.
      window.setTimeout(() => this.start(), 400);
    }
  };

  /**
   * The picture gets coarser when several came late while things moved, and stays
   * so: at rest a change would be seen. It gets finer again with the next movement,
   * if all of the last one was in time.
   */
  private keepUp(moves: boolean, since: number) {
    if (moves && !this.isMoving) {
      if (this.quality < 1 && this.inTime > 30) {
        this.quality = Math.min(1, this.quality * 1.2);
      }
      this.late = 0;
      this.inTime = 0;
    } else if (moves && since > LATE) {
      this.inTime = -Infinity;
      this.late += 1;
      if (this.late > 3) {
        this.late = 0;
        this.quality = Math.max(0.4, this.quality * 0.75);
      }
    } else if (moves) this.inTime += 1;
    this.isMoving = moves;
  }

  /** Size, corners and words change rarely, and reading them costs layout. */
  private measure(wearer: Wearer, now: number) {
    const { canvas } = wearer;
    const w = canvas.offsetWidth;
    const h = canvas.offsetHeight;
    const { size } = wearer;
    if (size && size.w === w && size.h === h && now - wearer.measured < 300) {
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
    lively = CALM,
  ) {
    gl.uniform1f(at("time"), this.time);
    gl.uniform1f(at("lively"), lively);
    gl.uniform2f(at("tilt"), this.tilt.x * lively, this.tilt.y * lively);
    gl.uniform1f(at("turn"), this.turn.x * lively);
    gl.uniform2f(at("view"), window.innerWidth, window.innerHeight);
    const rings = new Float32Array(RINGS * 4);
    this.rings.forEach(({ x, y, at: start, strength }, index) =>
      rings.set([x, y, (now - start) / 1000, strength * lively], index * 4),
    );
    gl.uniform4fv(at("rings"), rings);
    gl.uniform1i(at("ringCount"), this.rings.length);
  }

  private draw(now: number) {
    const gl = this.gl!;
    const sheet = this.sheet!;
    const { dense } = this;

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

    // Taken once. Every look at a canvas of the graphics chip is a copy of it.
    const picture =
      sheet instanceof HTMLCanvasElement
        ? sheet
        : sheet.transferToImageBitmap();
    for (const { wearer, spot } of pieces) {
      const { canvas, context } = wearer;
      if (canvas.width !== spot.w || canvas.height !== spot.h) {
        canvas.width = spot.w;
        canvas.height = spot.h;
      }
      context.drawImage(
        picture,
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
    if (picture instanceof ImageBitmap) picture.close();
  }
}

export const film = new Engine();
