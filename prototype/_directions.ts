// The three Dawn directions, in one place: pixels, back-screen copy, and the palette each relies on.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lab, mix, rgbFromLab, led, hexOf, type Lab, type Rgb } from "../src/color.ts";
import { skyRows } from "../src/sky.ts";
import { box, frontInto, img } from "./_preview.ts";
import { drawBitmapText } from "../../../tools/mockbar/fonts.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(HERE, "..");
const W = 72;
const H = 16;

const scale = (c: Lab, k: number): Lab => [c[0] * k, c[1] * k, c[2] * k];
const clamp = (v: number, lo = 0, hi = 1): number => (v < lo ? lo : v > hi ? hi : v);
const hex = (h: string): Lab => lab(h);
type Frame = Lab[];

function blank(): Frame {
  return new Array(W * H).fill(0).map(() => [0, 0, 0] as Lab);
}
function put(f: Frame, x: number, y: number, c: Lab): void {
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  f[y * W + x] = c;
}
function at(f: Frame, x: number, y: number): Lab {
  return f[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))] as Lab;
}

const SUN_CORE = hex("#FFFDF2");
const SUN_RIM = hex("#FFC24A");
const MOON = hex("#F2F0DC");
const STAR = hex("#DDE7FF");
const LEAD = hex("#05060A");

function disc(f: Frame, cx: number, cy: number, r: number, core: Lab, rim: Lab, bloom: number): void {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x - cx, y - cy);
      let c: Lab | null = null;
      if (d <= r - 1.2) c = mix(at(f, x, y), core, 0.92);
      else if (d <= r - 0.2) c = mix(at(f, x, y), rim, 0.78);
      else if (d <= r + 0.9) c = mix(at(f, x, y), rim, 0.4);
      else if (d <= r + 1.9) c = mix(at(f, x, y), rim, 0.14);
      else {
        const g = Math.exp(-(((d - r) / 7) ** 2)) * bloom;
        if (g > 0.02) c = mix(at(f, x, y), rim, g);
      }
      if (c) put(f, x, y, c);
    }
  }
}

function halfDisc(f: Frame, cx: number, cy: number, r: number, core: Lab, rim: Lab, bloom: number): void {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > r + 1.2) {
        const g = Math.exp(-(((d - r - 1.2) / 5.5) ** 2)) * bloom;
        if (g > 0.03) put(f, x, y, mix(at(f, x, y), rim, g));
        continue;
      }
      const face = d <= r - 1.4 ? core : d <= r - 0.3 ? mix(core, rim, 0.45) : rim;
      put(f, x, y, mix(at(f, x, y), face, 0.94));
    }
  }
}

const STARS: readonly (readonly [number, number, number])[] = [
  [3, 6, 0.8], [9, 2, 0.45], [14, 9, 0.55], [19, 4, 0.9], [24, 11, 0.35], [31, 6, 0.5], [39, 8, 0.4],
  [44, 2, 0.95], [49, 10, 0.5], [53, 5, 0.65], [58, 2, 0.45], [62, 8, 0.8], [66, 4, 0.5], [69, 12, 0.4],
];

function stars(f: Frame, k: number, skip?: (x: number, y: number) => boolean): void {
  for (const [x, y, b] of STARS) {
    if (skip && skip(x, y)) continue;
    put(f, x, y, mix(at(f, x, y), STAR, b * k));
  }
}

const rgb = (f: Frame): Rgb[] => f.map((c) => led(rgbFromLab(c)));

// ---------- A. Horizon: a window with water ----------
// Sky, a hot line where the world ends, the sun half sunk, its light running down toward you.
// At night the moon takes the sun's place; the water only glimmers.

export function dirHorizon(night: boolean): Frame {
  const f = blank();
  const rows = skyRows(night ? -14 : 6, 0);
  for (let y = 0; y <= 12; y++) {
    const c = rows[Math.min(15, Math.round((y / 12) * 15))] as Lab;
    for (let x = 0; x < W; x++) put(f, x, y, c);
  }
  const cx = 44;
  if (!night) {
    for (let x = 0; x < W; x++) {
      const k = Math.exp(-(((x - cx) / 22) ** 2));
      put(f, x, 12, mix(at(f, x, 12), hex("#FF6A12"), 0.55 * k));
    }
    halfDisc(f, cx, 12.5, 4.2, SUN_CORE, hex("#FFB43C"), 0.5);
  } else {
    stars(f, 1, (x, y) => Math.abs(x - 26) < 6 && Math.abs(y - 6) < 6);
    for (let x = 0; x < W; x++) {
      const k = Math.exp(-(((x - 26) / 24) ** 2));
      put(f, x, 12, mix(at(f, x, 12), hex("#7C88C0"), 0.32 * k));
    }
    disc(f, 26, 6, 3.2, MOON, hex("#CDD4EC"), 0.3);
  }
  for (let x = 0; x < W; x++) {
    const d = Math.abs(x - (night ? 26 : cx));
    const under = Math.exp(-((d / (night ? 3.2 : 6.2)) ** 2));
    const band = Math.exp(-((d / 24) ** 2));
    const hot = night ? hex("#6E7CB8") : hex("#FF8A20");
    const pale = night ? hex("#96A2D0") : hex("#FFE9B8");
    put(f, x, 13, mix(mix(at(f, x, 13), hot, 0.28 * band + 0.5 * under), pale, under * 0.4));
    put(f, x, 14, mix(at(f, x, 14), hot, 0.4 * under));
    put(f, x, 15, mix(at(f, x, 15), hot, 0.14 * under));
  }
  return f;
}

// ---------- B. Lancet: a stained-glass window ----------
// Three lights, a transom and a small round light, all in unlit lead. The sun burns through the round
// light at the top; the panes are jewel tones, so even the sky is filtered.

export function dirLancet(night: boolean): Frame {
  const f = blank();
  const rows = skyRows(night ? -14 : 6, 0);
  const pane = (x0: number, x1: number, y0: number, y1: number, tint: Lab, t: number): void => {
    for (let y = y0; y <= y1; y++) {
      const base = rows[Math.min(15, Math.round((y / 15) * 15))] as Lab;
      const edge = 1 - 0.3 * Math.min(1, Math.min(y - y0, y1 - y) / 1.5);
      for (let x = x0; x <= x1; x++) put(f, x, y, mix(base, tint, t * edge));
    }
  };
  const ROSE = hex("#C8386E");
  const AMBER = hex("#D8721C");
  const VIOLET = hex("#6A3A9C");
  const BLUE = hex("#2A4FB8");
  const t = night ? 0.55 : 0.26;
  pane(1, 22, 1, 14, ROSE, t);
  pane(24, 47, 1, 14, AMBER, t * 1.1);
  pane(49, 70, 1, 14, VIOLET, t);
  pane(1, 22, 1, 6, BLUE, t * 0.75);
  pane(24, 47, 1, 6, ROSE, t * 0.6);
  pane(49, 70, 1, 6, BLUE, t * 0.9);
  for (let y = 0; y < H; y++) {
    put(f, 0, y, LEAD);
    put(f, 23, y, LEAD);
    put(f, 48, y, LEAD);
    put(f, 71, y, LEAD);
  }
  for (let x = 0; x < W; x++) {
    put(f, x, 0, LEAD);
    put(f, x, 15, LEAD);
    put(f, x, 7, LEAD);
  }
  for (let y = 0; y <= 8; y++) {
    for (let x = 0; x < W; x++) if (Math.hypot(x - 36, y - 7) < 4.6) put(f, x, y, LEAD);
  }
  if (!night) halfDisc(f, 36, 7, 3.4, SUN_CORE, hex("#FFC24A"), 0.55);
  else disc(f, 36, 7, 2.8, MOON, hex("#CDD4EC"), 0.22);
  if (night) stars(f, 0.8, (x, y) => x === 23 || x === 48 || y === 7 || y === 0 || y === 15 || x === 0 || x === 71);
  return f;
}

// ---------- C. Roomlight: a lamp that fills the room ----------
// No disc, no line: one body of light over the whole front, hottest where the light hangs and falling
// into the corners, as a lamp lights a wall. The sky is only the colour it throws.

export function dirRoomlight(night: boolean): Frame {
  const f = blank();
  const rows = skyRows(night ? -14 : 6, 0);
  const cx = night ? 30 : 46;
  const cy = night ? 5 : 9;
  const core = night ? hex("#C8D2F2") : hex("#FFF3C8");
  const warm = night ? hex("#6C7CBC") : hex("#FFB040");
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const base = rows[y] as Lab;
      // An ellipse of light thrown on a wall: rings at 100, 40, 18 and 8 per cent, stepped, so the
      // falloff reads as light and not as a gradient. The corners stay dark.
      const d = Math.hypot((x - cx) / 27, (y - cy) / 8.6);
      const ring = d < 0.34 ? 1 : d < 0.5 ? 0.42 : d < 0.66 ? 0.2 : d < 0.84 ? 0.09 : 0.02;
      const corner = Math.max(0, 1 - Math.hypot((x - cx) / 62, (y - cy) / 15) ** 2);
      const light = ring * (0.35 + 0.65 * corner);
      // The room is dark; the ellipse is nearly all the light there is.
      const room = mix(scale(base, 0.5), warm, 0.16);
      put(f, x, y, mix(mix(room, warm, 0.62 * light), core, 0.66 * (d < 0.3 ? 1 : d < 0.42 ? 0.4 : 0.1)));
    }
  }
  if (night) stars(f, 0.45, (x, y) => Math.hypot(x - cx, y - cy) < 15);
  return f;
}

// ---------- The set, and each direction's back ----------

export interface Shot {
  golden: Rgb[];
  night: Rgb[];
  palette: string[];
  litGolden: number;
  litNight: number;
}

function litOf(p: readonly Rgb[]): number {
  return p.reduce((n, v) => (v !== 0 ? n + 1 : n), 0);
}

function paletteOf(p: readonly Rgb[]): string[] {
  const seen: Record<number, boolean> = {};
  const out: string[] = [];
  for (const v of p) {
    if (v === 0 || seen[v]) continue;
    seen[v] = true;
    out.push(hexOf(v));
  }
  return out;
}

export function renderDirections(): Record<string, Shot> {
  const out: Record<string, Shot> = {};
  for (const [name, fn] of Object.entries(DIRS)) {
    const golden = rgb(fn(false));
    const night = rgb(fn(true));
    out[name] = {
      golden,
      night,
      palette: [...new Set([...paletteOf(golden), ...paletteOf(night)])],
      litGolden: litOf(golden),
      litNight: litOf(night),
    };
  }
  return out;
}

const DIRS = { horizon: dirHorizon, lancet: dirLancet, roomlight: dirRoomlight } as const;

/** The back's copy: the same facts in every direction, said the way that direction is about. */
export function backLines(name: string): { text: string; x: number; y: number; font: string; grey: number }[] {
  const G = 0x888888;
  const W_ = 0xffffff;
  const head = { text: "DAWN", x: 2, y: 2, font: "small", grey: G };
  const where = { text: "LONDON", x: 148 - 2 - "LONDON".length * 5, y: 2, font: "small", grey: G };
  const rule = { text: "", x: 2, y: 13, font: "small", grey: 0x111111 };
  const foot = { text: "START: 20 S PREVIEW", x: 2, y: 66, font: "small", grey: G };
  const foot2 = { text: "BACK: QUIT", x: 148 - 2 - 10 * 5, y: 66, font: "small", grey: G };
  const big = { text: "SUN 6 UP", x: 2, y: 18, font: "large", grey: W_ };
  const l1 = { text: "SETS 16:02", x: 2, y: 38, font: "bold", grey: W_ };
  const l2 =
    name === "horizon"
      ? { text: "LIGHT ON THE WATER", x: 2, y: 52, font: "small", grey: G }
      : name === "lancet"
        ? { text: "THE GLASS TAKES IT", x: 2, y: 52, font: "small", grey: G }
        : { text: "THE ROOM WARMS", x: 2, y: 52, font: "small", grey: G };
  return [head, where, rule, big, l1, l2, foot, foot2];
}
