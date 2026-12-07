// Preview rasteriser for the direction PNGs: the front as 10x LED dots, the back as 4x grey squares,
// plus a small caption strip drawn with mockbar's bitmap font.
import fs from "node:fs";
import { encodePngRGB } from "../../../tools/mockbar/png.mjs";
import { drawBitmapText } from "../../../tools/mockbar/fonts.mjs";

export const W = 72;
export const H = 16;
const CELL = 10;
const DOT = 8;

export interface Img {
  w: number;
  h: number;
  buf: Uint8Array;
}

export function img(w: number, h: number): Img {
  return { w, h, buf: new Uint8Array(w * h * 3) };
}

export function fill(c: Img, x: number, y: number, r: number, g: number, b: number): void {
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
  const i = (y * c.w + x) * 3;
  c.buf[i] = r;
  c.buf[i + 1] = g;
  c.buf[i + 2] = b;
}

export function box(c: Img, x0: number, y0: number, w: number, h: number, rgb: readonly [number, number, number]): void {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) fill(c, x0 + x, y0 + y, rgb[0], rgb[1], rgb[2]);
}

/** One frame of 72x16 as LEDs: 8 px rounded dots in 10 px cells, faint grid on the unlit ones. */
export function frontInto(c: Img, pixels: readonly number[], ox: number, oy: number): void {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = pixels[y * W + x];
      const on = v !== 0;
      const r = on ? (v >> 16) & 255 : 0x0c;
      const g = on ? (v >> 8) & 255 : 0x0c;
      const b = on ? v & 255 : 0x0c;
      for (let j = 0; j < DOT; j++) {
        for (let i = 0; i < DOT; i++) {
          if (Math.min(i, DOT - 1 - i) + Math.min(j, DOT - 1 - j) < 1) continue;
          fill(c, ox + x * CELL + 1 + i, oy + y * CELL + 1 + j, r, g, b);
        }
      }
    }
  }
}

/** A caption above a frame, 2x the bitmap font, in a low grey so it does not compete. */
export function caption(c: Img, text: string, x: number, y: number, grey = 0x8a): void {
  drawBitmapText(text, "small", 0, 0, "", (px: number, py: number) => {
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) fill(c, x + px * 2 + i, y + py * 2 + j, grey, grey, grey);
  }, 10000);
}

export function save(c: Img, file: string): void {
  fs.mkdirSync(file.slice(0, file.lastIndexOf("/")), { recursive: true });
  fs.writeFileSync(file, encodePngRGB(c.w, c.h, c.buf));
}

/** The back: 160x80 in 16 greys, 4x squares, the right 12 px left empty for the firmware. */
export function backInto(c: Img, lines: readonly { text: string; x: number; y: number; font: string; grey: number }[], ox: number, oy: number): void {
  const BW = 160;
  const BH = 80;
  const grey = new Uint8Array(BW * BH);
  for (const l of lines) {
    if (l.text === "") {
      // A rule: one row of #111111, drawn under the header.
      for (let x = l.x; x < BW - 14; x++) grey[l.y * BW + x] = 0x11;
      continue;
    }
    drawBitmapText(l.text, l.font, l.x, l.y, "", (px: number, py: number) => {
      if (px >= 0 && px < BW - 12 && py >= 0 && py < BH) grey[py * BW + px] = Math.round(l.grey / 17) * 17;
    }, BW - 12);
  }
  const SC = 4;
  for (let y = 0; y < BH; y++) {
    for (let x = 0; x < BW; x++) {
      const v = grey[y * BW + x];
      box(c, ox + x * SC, oy + y * SC, SC, SC, [v, v, v]);
    }
  }
}
