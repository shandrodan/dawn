// Renders the three Dawn directions to prototype/directions/:
//   <name>-front.png  golden hour over night, 10x LED preview, captions
//   <name>-back.png   4x, 16 greys
// Run: node prototype/build-directions.mjs
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { img, frontInto, caption, save, backInto } from "./_preview.ts";
import { renderDirections, backLines } from "./_directions.ts";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "directions");
fs.mkdirSync(OUT, { recursive: true });

const PAD = 4;
const HEAD = 30;
const GAP = 22;
const FW = 72 * 10;
const FH = 16 * 10;
const BW = 160 * 4;
const BH = 80 * 4;

const shots = renderDirections();
const report = [];

function page(w: number, h: number) {
  const c = img(w, h);
  for (let i = 0; i < c.buf.length; i += 3) {
    c.buf[i] = 0x0a;
    c.buf[i + 1] = 0x0a;
    c.buf[i + 2] = 0x0c;
  }
  return c;
}

for (const [name, shot] of Object.entries(shots)) {
  const front = page(FW + PAD * 2, HEAD + FH * 2 + GAP + PAD * 2);
  caption(front, "GOLDEN HOUR", PAD, 8);
  frontInto(front, shot.golden, PAD, 20);
  caption(front, "NIGHT", PAD, HEAD + FH + 12);
  frontInto(front, shot.night, PAD, HEAD + FH + GAP);
  save(front, path.join(OUT, `${name}-front.png`));

  const back = page(BW + PAD * 2, HEAD + BH + PAD);
  caption(back, "BACK", PAD, 8);
  backInto(back, backLines(name), PAD, 22);
  save(back, path.join(OUT, `${name}-back.png`));

  report.push(
    `${name}: golden ${shot.litGolden}/1152 lit (${((shot.litGolden / 1152) * 100).toFixed(0)}%), ` +
      `night ${shot.litNight} lit, ${shot.palette.length} colours`,
  );
}

console.error(report.join("\n"));
