/**
 * The front, as 72x16 pixels: sky, glow, sun or moon, stars, and the few marks that sit on top. Pure: a Scene goes in,
 * pixels and XPM2 strips come out.
 */
import { hexOf, lab, led, mix, rgbFromLab, rgbOf, shade, type Lab, type Rgb } from "./color.ts";
import { FACE, faceWidth } from "./face.ts";
import { skyRows } from "./sky.ts";

export const W = 72;
export const H = 16;

export type Body =
  /** The live sun: x and y are the top left of its 2x2 centre. */
  | { kind: "sun"; x: number; y: number }
  /** The sunrise of the wake-up light and the preview: a big disc coming up in the middle. */
  | { kind: "rise" }
  /** The moon: x and y are its centre; phase as in sun.ts. */
  | { kind: "moon"; x: number; y: number; phase: number; south: boolean };

export interface Scene {
  elevation: number;
  /** Cloud cover, 0 to 1. */
  cloud: number;
  /** Star brightness, 0 to 1. */
  stars: number;
  /** Radians of the slow twinkle, one full cycle about a minute and a half. */
  readonly twinklePhase: number;
  body: Body | null;
  /** The small rising-sun mark in the top left: the wake-up is armed. */
  armed?: boolean;
  /** A time or a word in the pixel face, on the side away from the sun. */
  words?: { text: string; side: "left" | "right" };
  /** Lamp brightness being set, 0 to 100: a bar of light along the bottom. */
  meter?: number;
  /** Darkens the sky behind the light under the wheel or under Start. */
  wheelShade?: boolean;
  startShade?: boolean;
  /** A green glow under Start, 0 to 1: the press that began the preview. */
  startFlash?: number;
  /** The sky taking the light back after the lamp: 0 to 1, and the lamp level it came from. */
  settle?: { k: number; level: number };
  /** Rows lit, counted from the horizon; light comes up from there. */
  reveal?: number;
}

// ---------- Colours that depend on the sun's height ----------

type Stops = readonly (readonly [number, Lab])[];

const stops = (list: readonly (readonly [number, string])[]): Stops => list.map(([el, hex]) => [el, lab(hex)] as const);

function at(list: Stops, el: number): Lab {
  let i = 0;
  while (i < list.length - 2 && el > list[i + 1][0]) i++;
  const t = Math.max(0, Math.min(1, (el - list[i][0]) / (list[i + 1][0] - list[i][0])));
  return mix(list[i][1], list[i + 1][1], t);
}

/** The light along the horizon, around the sun. */
const HORIZON_GLOW = stops([
  [-9, "#7A3A9C"],
  [-5, "#FF5A7A"],
  [-1, "#FF7418"],
  [4, "#FFC22E"],
  [14, "#FFF0C0"],
]);
/** The sun's rim; its centre is paler still. */
const SUN = stops([
  [0, "#FF7A10"],
  [5, "#FFA814"],
  [20, "#FFD030"],
  [40, "#FFE45A"],
]);
const RISE = stops([
  [-1, "#FF4A10"],
  [3, "#FF8A14"],
  [8, "#FFC030"],
  [16, "#FFE680"],
]);

const WHITE = lab("#FFFFFF");
const SUN_CORE = lab("#FFFCEB");
const MOON = lab("#F4F0D8");
const EARTHSHINE = lab("#9098C0");
const STAR = lab("#E4E9FF");
const GREEN = lab("#3DDC84");

const clamp = (v: number): number => Math.max(0, Math.min(1, v));

/** How strong the glow along the horizon is: strongest with the sun on it. */
export function glowStrength(el: number): number {
  if (el < -10) return 0;
  if (el < -1) return ((el + 10) / 9) * 0.9;
  if (el < 5) return 0.9;
  if (el < 22) return 0.9 - ((el - 5) / 17) * 0.68;
  return 0.22;
}

// ---------- Stars ----------

/** x, y, brightness. Rows 0 and 1 are left to the twinkling ones (animations/ambient.anim). */
export const STARS: readonly (readonly [number, number, number])[] = [
  [3, 6, 0.8], [9, 3, 0.45], [14, 9, 0.55], [19, 4, 0.9], [24, 11, 0.35], [28, 6, 0.5], [33, 2, 0.7], [39, 8, 0.4],
  [44, 3, 0.95], [49, 10, 0.5], [53, 5, 0.65], [58, 2, 0.45], [62, 8, 0.8], [66, 4, 0.5], [69, 11, 0.4], [11, 13, 0.3],
];

// ---------- Shapes ----------

/** The live sun, 4x4 with the corners left to its halo. "o" is the rim, "#" the hot centre. */
const SUN_SHAPE = [".oo.", "o##o", "o##o", ".oo."];

/** Half a sun on its horizon, 5x3: the wake-up is armed. */
const MARK = ["..#..", ".###.", "#####"];

/** The rising disc's centre row: below the screen until the sun is nearly up, then up to the middle. */
export function riseCentre(el: number): number {
  return 21 - Math.max(0, el + 3) * (13 / 19);
}

const RISE_X = 36;
const RISE_R = 5.6;

/** The horizon line, as a row: sky rows 0 to HORIZON, water rows HORIZON + 1 to 15. */
export const HORIZON = 12;
/** The water's reflection of the sky above it, per row below the horizon: dim, but visibly water. */
const WET = [0.2, 0.12, 0.06];

// ---------- Composition ----------

export function renderScene(scene: Scene): Rgb[] {
  const el = scene.elevation;
  const cloud = scene.cloud;
  const rows = skyRows(el, cloud);
  const pixels: Lab[] = [];
  const keys: number[] = [];

  const body = scene.body;
  const rise = body?.kind === "rise";
  const sun = body?.kind === "sun" ? body : null;
  const glowX = sun ? sun.x + 0.5 : rise ? RISE_X : null;
  const strength = glowX === null ? 0 : glowStrength(el) * (1 - 0.75 * cloud);
  const glow = at(HORIZON_GLOW, el);
  const riseColor = at(RISE, el);
  const riseY = riseCentre(el);
  const haloColor = rise ? riseColor : at(SUN, el);

  // The whole sky lands on the horizon, so the gradient is compressed into the rows above it.
  const sky: Lab[] = [];
  for (let y = 0; y <= HORIZON; y++) sky.push(rows[Math.round((y / HORIZON) * 15)]);

  // Each falloff is computed once per column and row, then stepped, so a frame uses few colours.
  const across: number[] = [];
  for (let x = 0; x < W; x++) {
    const d = glowX === null ? 99 : (x - glowX) / (rise ? 24 : 19);
    across.push(Math.exp(-d * d));
  }
  const up: number[] = [];
  for (let y = 0; y < H; y++) up.push(Math.pow(Math.min(y, HORIZON) / HORIZON, 2.1));

  const cache: Record<number, Lab> = {};
  for (let y = 0; y <= HORIZON; y++) {
    for (let x = 0; x < W; x++) {
      const h = strength > 0 ? Math.round(strength * across[x] * up[y] * 8) : 0;
      let r = 0;
      if (sun) {
        const dx = x - (sun.x + 0.5);
        const dy = y - (sun.y + 0.5);
        const f = 1 - Math.sqrt(dx * dx + dy * dy) / 7;
        // A wide, soft bloom around the disc, then the tight one that melts into it.
        const soft = Math.exp(-(dx * dx + dy * dy) / 9) * 0.45;
        if (f > 0) r = Math.round(Math.min(1, f * f + soft) * (1 - 0.7 * cloud) * 6);
      } else if (rise && el > -3) {
        const dx = x - RISE_X;
        const dy = y - riseY;
        const f = 1 - (Math.sqrt(dx * dx + dy * dy) - RISE_R) / 11;
        if (f > 0) r = Math.round(clamp(f) * clamp(f) * clamp((el + 3) / 5) * (1 - 0.6 * cloud) * 6);
      }
      const key = y * 100 + h * 10 + r;
      let c = cache[key];
      if (!c) {
        c = h > 0 ? mix(sky[y], glow, h / 8) : sky[y];
        if (r > 0) c = mix(c, haloColor, (r / 6) * (rise ? 0.75 : 0.62));
        cache[key] = c;
      }
      pixels.push(c);
      keys.push(key);
    }
  }

  // The water: almost black, keeping a stepped reflection of the sky band just above it so the line
  // reads as water and not as a cut-off. A floor keeps the dim rows lit, as the sky's own floor does.
  for (let j = 0; j < 3; j++) {
    const c = mix([0, 0, 0] as Lab, sky[HORIZON], WET[j] * (1 - 0.45 * cloud));
    const base: Lab = [Math.max(0.05, c[0]), c[1], c[2]];
    for (let x = 0; x < W; x++) {
      pixels.push(base);
      keys.push(-1);
    }
  }

  const put = (x: number, y: number, c: Lab) => {
    if (x >= 0 && x < W && y >= 0 && y < H) {
      pixels[y * W + x] = c;
      keys[y * W + x] = -1;
    }
  };
  const get = (x: number, y: number): Lab => pixels[y * W + x];

  if (scene.stars > 0.03) {
    // Two stars breathe at a time, a slow ramp rather than a blink, so the night has a sign of life.
    for (const [x, y, b] of STARS) {
      if (body?.kind === "moon" && Math.abs(x - body.x) < 6 && Math.abs(y - body.y) < 6) continue;
      const tw = 1 + 0.55 * Math.sin(scene.twinklePhase + x * 1.7) * scene.stars;
      const k = Math.min(1, b * scene.stars * tw);
      put(x, y, mix(get(x, y), STAR, k));
    }
  }

  if (sun) {
    const rim = mix(haloColor, rows[Math.max(0, Math.min(15, sun.y))], 0.45 * cloud);
    const core = mix(mix(SUN_CORE, haloColor, el < 5 ? 0.25 : 0), rim, 0.5 * cloud);
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 4; i++) {
        const ch = SUN_SHAPE[j][i];
        if (ch !== ".") put(sun.x - 1 + i, sun.y - 1 + j, ch === "#" ? core : rim);
      }
    }
  }

  if (rise && el > -3) {
    const dim = 0.5 * cloud;
    for (let y = 0; y < H; y++) {
      for (let x = RISE_X - 7; x <= RISE_X + 7; x++) {
        const dx = x - RISE_X;
        const dy = y - riseY;
        const d = Math.sqrt(dx * dx + dy * dy);
        // Half-lit edge pixels let the disc climb smoothly.
        const cover = Math.round(clamp(RISE_R + 0.5 - d) * 2) / 2;
        if (cover <= 0) continue;
        const face = d < RISE_R - 2.4 ? mix(riseColor, WHITE, 0.5) : d < RISE_R - 1.1 ? mix(riseColor, WHITE, 0.2) : riseColor;
        put(x, y, mix(get(x, y), face, cover * (1 - dim)));
      }
    }
  }

  if (body?.kind === "moon") drawMoon(body, cloud, get, put);

  // The sun's column on the water: the brightest thing below the horizon line. It narrows with depth,
  // steps down every row, and breaks into dashes by skipping columns, so it reads as light on water
  // rather than a painted block.
  if (glowX !== null && (sun || (rise && el > -3))) {
    const hotCol = rise ? riseColor : mix(at(SUN, el), WHITE, 0.35);
    const wide = rise ? 5.4 : 6.6;
    for (let y = HORIZON + 1; y < H; y++) {
      const depth = (y - HORIZON) / (H - 1 - HORIZON);
      const narrow = 1 - 0.5 * depth;
      const fade = 1 - 0.62 * depth;
      // Every other row shifted one pixel and dimmed: the surface is not still.
      const shift = (y - HORIZON) % 2 === 0 ? 0 : 1;
      const dim = (y - HORIZON) % 2 === 0 ? 1 : 0.72;
      for (let x = 0; x < W; x++) {
        const d = Math.abs(x - glowX - shift + 0.5);
        const col = Math.exp(-((d / (wide * narrow)) ** 2)) * fade * dim;
        if (col < 0.05) continue;
        put(x, y, mix(get(x, y), hotCol, col * (rise ? 0.8 : 0.66)));
      }
      // A dash gap: one column on either side of the column's core goes dark, alternating per row.
      const gapAt = Math.round(glowX) + ((y - HORIZON) % 2 === 0 ? 2 : -2);
      put(gapAt, y, mix(get(gapAt, y), [0, 0, 0] as Lab, 0.55));
    }
  }

  // From here on the work is on final sRGB values.
  const out: Rgb[] = [];
  const lit: Record<number, Rgb> = {};
  for (let i = 0; i < pixels.length; i++) {
    const c = pixels[i];
    // Untouched sky pixels share a conversion.
    const key = keys[i];
    if (c === cache[key]) {
      let v = lit[key];
      if (v === undefined) v = lit[key] = rgbFromLab(c);
      out.push(v);
    } else {
      out.push(rgbFromLab(c));
    }
  }

  if (scene.startFlash && scene.startFlash > 0) startFlash(out, scene.startFlash);
  if (scene.settle && scene.settle.k > 0) settleLight(out, scene.settle.k, scene.settle.level);
  if (scene.wheelShade) shadeBox(out, 54, 0, 16, 3, 0.18);
  if (scene.startShade) shadeBox(out, 15, 0, 42, 4, 0.22);

  const ledCache: Record<number, Rgb> = {};
  for (let i = 0; i < out.length; i++) {
    const v = out[i];
    let l = ledCache[v];
    if (l === undefined) l = ledCache[v] = led(v);
    out[i] = l;
  }

  if (scene.armed) drawOutlined(out, MARK, 1, 1, rgbOf("#FFB000"));
  if (scene.words) drawWords(out, scene.words.text, scene.words.side);
  if (scene.meter !== undefined) drawMeter(out, scene.meter);

  // A sunrise is not a black card with a lit bottom edge. Above the revealed rows the pre-dawn sky
  // stays lit, and at −13° the sky model itself is nearly black, so those rows are lifted to a deep
  // indigo floor: the light climbs out of sky, not out of a hole.
  if (scene.reveal !== undefined) {
    const top = H - scene.reveal;
    const pre = skyRows(Math.max(el, -8), 0);
    for (let y = 0; y < top; y++) {
      const t = top === 1 ? 1 : y / (top - 1);
      const floor = pre[Math.min(15, Math.round((t) * 15))];
      const k = 0.55 + 0.45 * t;
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const c = mix(lab(hexOf(out[i])), floor, 0.82);
        out[i] = shade(rgbFromLab(c), k * k);
      }
    }
  }
  return out;
}

function drawMoon(
  moon: { x: number; y: number; phase: number; south: boolean },
  cloud: number,
  get: (x: number, y: number) => Lab,
  put: (x: number, y: number, c: Lab) => void,
): void {
  const R = 3.4;
  const k = Math.cos(2 * Math.PI * moon.phase);
  const waxing = moon.phase < 0.5;
  // A wide soft bloom around the moon, 3 px of falloff, then the disc sits on it.
  for (let dy = -7; dy <= 7; dy++) {
    for (let dx = -7; dx <= 7; dx++) {
      const x = moon.x + dx;
      const y = moon.y + dy;
      if (x < 0 || x >= W || y < 0 || y >= H) continue;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d <= R) continue;
      const g = Math.exp(-(((d - R) / 2.8) ** 2)) * 0.2 * (1 - 0.6 * cloud);
      if (g > 0.01) put(x, y, mix(get(x, y), MOON, g));
    }
  }
  // South of the equator the lit side is mirrored.
  const flip = moon.south ? -1 : 1;
  for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      const x = moon.x + dx;
      const y = moon.y + dy;
      if (x < 0 || x >= W || y < 0 || y >= H) continue;
      const d = Math.sqrt(dx * dx + dy * dy);
      const cover = clamp(R + 0.6 - d);
      if (cover <= 0) {
        // A faint halo, as wide as the moon is full.
        const f = 1 - (d - R) / 2.6;
        if (f > 0) put(x, y, mix(get(x, y), MOON, Math.round(f * f * (1 - k) * 2) * 0.05 * (1 - cloud)));
        continue;
      }
      const half = Math.sqrt(Math.max(0, R * R - dy * dy));
      const side = dx * flip;
      // Signed distance past the terminator, in pixels: positive is sunlit.
      const past = waxing ? side - k * half : -k * half - side;
      const light = moon.phase < 0.03 || moon.phase > 0.97 ? 0 : clamp(past + 0.5);
      const under = get(x, y);
      const dark = mix(under, EARTHSHINE, 0.2);
      put(x, y, mix(under, mix(dark, MOON, Math.round(light * 3) / 3), cover * (1 - 0.6 * cloud)));
    }
  }
}

function shadeBox(out: Rgb[], x: number, y: number, w: number, h: number, k: number): void {
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      // The bottom row and the end columns shade less, so the box has no hard edge.
      const soft = j === h - 1 || i === 0 || i === w - 1 ? Math.min(1, k * 2.6) : k;
      const at = (y + j) * W + x + i;
      out[at] = shade(out[at], soft);
    }
  }
}

/** DESIGN.md "glow under a control": rows 0-3 at 100, 40, 18, 8 %, the lower two pulled in. */
function startFlash(out: Rgb[], strength: number): void {
  const levels = [1, 0.4, 0.18, 0.08];
  const inset = [0, 0, 1, 2];
  for (let y = 0; y < 4; y++) {
    for (let x = 17 + inset[y]; x <= 54 - inset[y]; x++) {
      out[y * W + x] = rgbFromLab(mix(lab(hexOf(out[y * W + x])), GREEN, levels[y] * strength));
    }
  }
}

/** Draws a "#" shape with a dark 1 px rim, readable on any sky. */
function drawOutlined(out: Rgb[], rows: readonly string[], x: number, y: number, color: Rgb): void {
  const on = (i: number, j: number) => rows[j]?.[i] === "#";
  for (let j = -1; j <= rows.length; j++) {
    for (let i = -1; i <= rows[0].length; i++) {
      const px = x + i;
      const py = y + j;
      if (px < 0 || px >= W || py < 0 || py >= H) continue;
      const at = py * W + px;
      if (on(i, j)) {
        out[at] = color;
        continue;
      }
      let near = false;
      for (let b = -1; b <= 1 && !near; b++) for (let a = -1; a <= 1; a++) if (on(i + a, j + b)) near = true;
      if (near) out[at] = shade(out[at], 0.16);
    }
  }
}

/** Where words start: 1 px in from the chosen edge, plus the rim. */
export function wordsX(text: string, side: "left" | "right"): number {
  return side === "left" ? 2 : W - 2 - faceWidth(text);
}

export const WORDS_Y = 4;

function drawWords(out: Rgb[], text: string, side: "left" | "right"): void {
  // One mask for the whole word, so one glyph's rim never eats the next glyph.
  const rows: string[] = [];
  for (let j = 0; j < 10; j++) {
    let row = "";
    for (let i = 0; i < text.length; i++) row += (i > 0 ? "." : "") + (FACE[text[i]]?.[j] ?? "");
    rows.push(row);
  }
  drawOutlined(out, rows, wordsX(text, side), WORDS_Y, 0xffffff);
}

const BLOOM = [0.45, 0.3, 0.2, 0.12, 0.08, 0.05];

/** DESIGN.md "floor of light": rows 15, 14, 13 at 100, 40, 14 per cent, closing in from both ends. */
function settleLight(out: Rgb[], k: number, level: number): void {
  const amber = lab("#FFB040");
  const levels = [0.14, 0.4, 1];
  // A brighter lamp hands back a longer, warmer pool of light; the dimmer one gives back less.
  const k2 = clamp(level / 100);
  const reach = Math.round(24 + 34 * k2);
  for (let y = 13; y <= 15; y++) {
    const amount = levels[y - 13] * k * 0.5 * k2;
    const half = reach - (15 - y) * 7;
    if (half <= 0) continue;
    const inset = 2 + (15 - y) * 2;
    for (let x = Math.max(inset, 36 - half); x < Math.min(W - inset, 36 + half); x++) {
      out[y * W + x] = rgbFromLab(mix(lab(hexOf(out[y * W + x])), amber, amount));
    }
  }
}

/** DESIGN.md "progress edge": a 3 px hot edge, then a bloom into black. Rows 14 and 15 on a black floor. */
function drawMeter(out: Rgb[], value: number): void {
  for (let x = 0; x < W; x++) {
    out[12 * W + x] = shade(out[12 * W + x], 0.3);
    for (let y = 13; y < H; y++) out[y * W + x] = 0;
  }
  const width = Math.max(1, Math.round(70 * clamp(value / 100)));
  const dim = lab("#8A4A00");
  const full = lab("#FFC23A");
  for (let x = 1; x < 71; x++) {
    const i = x - 1;
    let color: Rgb = 0;
    if (i < width - 3) color = rgbFromLab(mix(dim, full, i / Math.max(1, width - 3)));
    else if (i < width) color = rgbOf("#FFF6D6");
    else if (i - width < BLOOM.length) color = shade(rgbOf("#FFC23A"), BLOOM[i - width]);
    out[14 * W + x] = color;
    out[15 * W + x] = color;
  }
}

// ---------- XPM2 ----------

export interface Strip {
  x: number;
  data: string;
}

const CODES = "abcdefghijklmnopqrstuvwxyzABCDEF";

function xpm(pixels: readonly Rgb[], x0: number, x1: number, palette: readonly Rgb[]): string {
  let out = `! XPM2\n${x1 - x0} ${H} ${palette.length} 1`;
  const code: Record<number, string> = {};
  for (let i = 0; i < palette.length; i++) {
    code[palette[i]] = CODES[i];
    out += `\n${CODES[i]} c ${hexOf(palette[i])}`;
  }
  for (let y = 0; y < H; y++) {
    let row = "\n";
    for (let x = x0; x < x1; x++) row += code[pixels[y * W + x]];
    out += row;
  }
  return out;
}

/**
 * The frame as XPM2 images. The firmware allows 32 colours an image and a sunset has more, so the frame is cut into as
 * few column strips as hold their own colours. Nothing is rounded away.
 */
export function toStrips(pixels: readonly Rgb[]): Strip[] {
  const strips: Strip[] = [];
  let start = 0;
  let palette: Rgb[] = [];
  let seen: Record<number, boolean> = {};
  for (let x = 0; x < W; x++) {
    const fresh: Rgb[] = [];
    for (let y = 0; y < H; y++) {
      const c = pixels[y * W + x];
      if (!seen[c]) {
        seen[c] = true;
        fresh.push(c);
      }
    }
    if (palette.length + fresh.length > CODES.length) {
      strips.push({ x: start, data: xpm(pixels, start, x, palette) });
      start = x;
      palette = [];
      seen = {};
      x -= 1; // this column opens the next strip
      continue;
    }
    for (const c of fresh) palette.push(c);
  }
  strips.push({ x: start, data: xpm(pixels, start, W, palette) });
  return strips;
}

/** A 1x1 nothing, to empty a strip that this frame does not need. */
export const BLANK_XPM = "! XPM2\n1 1 1 1\n. c none\n.";
