// Draws Dawn's app icons: a sun half over a horizon line, with its light on the water.
//
//   node tools/icons.mjs          writes src/appmeta/icon_front_8x8.png and icon_back_11x11.png, then checks them
//
// Both are 8 bits per channel RGBA, every pixel fully opaque or fully transparent. No dependencies: a PNG is a
// signature, an IHDR, one zlib-deflated IDAT and an IEND, and node:zlib deflates it.
import { deflateSync, inflateSync } from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";

const CRC_TABLE = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** rows: arrays of [r,g,b,a] per pixel. */
function png(rows) {
  const height = rows.length;
  const width = rows[0].length;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bits per channel
  ihdr[9] = 6; // truecolour with alpha
  const raw = [];
  for (const row of rows) {
    raw.push(0); // no filter
    for (const px of row) raw.push(px[0], px[1], px[2], px[3]);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.from(raw))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const CLEAR = [0, 0, 0, 0];
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16), 255];

// The front: three tones of sun, lit from the top right, and the water it falls on.
const LIGHT = hex("#FFEFB8");
const BODY = hex("#FFB93C");
const SHADE = hex("#C96A16");
const WATER = hex("#4C86A6");

// 8x8. "." clear, 1 light, 2 body, 3 shade, w water, r the sun's light on the water.
const FRONT = [
  "........",
  "...11...",
  "..2111..",
  ".322111.",
  ".332211.",
  "wwwwwwww",
  "...rr...",
  "........",
];

// 11x11 in one grey: the dome, the horizon line, and a short block of light on the water. A mirrored dome
// under the line reads as one diamond, so the reflection stays narrow.
const BACK = [
  "...........",
  "....###....",
  "...#####...",
  "..#######..",
  ".#########.",
  "###########",
  "....###....",
  "....###....",
  "...........",
  "...........",
  "...........",
];

const GREY = hex("#888888");

const FRONT_MAP = { ".": CLEAR, 1: LIGHT, 2: BODY, 3: SHADE, w: WATER, r: BODY };
const rows = (grid, map) => grid.map((row) => [...row].map((c) => map[c]));

const files = [
  ["src/appmeta/icon_front_8x8.png", 8, 8, rows(FRONT, FRONT_MAP)],
  ["src/appmeta/icon_back_11x11.png", 11, 11, rows(BACK, { ".": CLEAR, "#": GREY })],
];

for (const [file, width, height, pixels] of files) {
  writeFileSync(file, png(pixels));
  // Read it back: size, bit depth, and that each pixel is fully opaque or fully transparent.
  const bytes = readFileSync(file);
  const w = bytes.readUInt32BE(16);
  const h = bytes.readUInt32BE(20);
  const raw = inflateSync(bytes.subarray(41, bytes.length - 12));
  const colours = new Set();
  let bad = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * (w * 4 + 1) + 1 + x * 4;
      const a = raw[i + 3];
      if (a !== 0 && a !== 255) bad++;
      if (a === 255) colours.add(`#${[0, 1, 2].map((k) => raw[i + k].toString(16).padStart(2, "0")).join("")}`);
    }
  }
  const ok = w === width && h === height && bytes[24] === 8 && bytes[25] === 6 && bad === 0;
  console.log(`${file}: ${w}x${h}, 8-bit RGBA, ${colours.size} colours (${[...colours].join(" ")}), half-alpha ${bad}, ${ok ? "OK" : "FAIL"}`);
}
