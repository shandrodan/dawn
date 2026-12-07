// Polish screenshots for prototype/NOTES.md: the resting front at golden hour and at night, four frames
// of the Start preview, and the back. Run: node tools/polish-shots.mjs
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { createBar } from "../../../tools/mockbar/index.mjs";

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(APP_DIR, "screenshots/polish");
fs.mkdirSync(OUT, { recursive: true });

const GOLDEN = Date.parse("2026-06-21T19:40:00Z");
const NIGHT = Date.parse("2026-06-21T01:00:00Z");
// Golden hour with the sun well above the water, so the reflection has somewhere to run.
const LOW = Date.parse("2026-06-21T18:50:00Z");

async function open(at) {
  const bar = createBar({
    appDir: APP_DIR,
    startTime: at,
    settings: {},
    localStorage: { "dawn.place": "LONDON|51.51|-0.13|0|ip" },
    net: async () => {
      throw new TypeError("socket error");
    },
  });
  await bar.start();
  await bar.flush();
  return bar;
}

const shot = (bar, name) => bar.screenshot("front", path.join(OUT, `${name}.png`), { scale: 8 });

const golden = await open(GOLDEN);
await shot(golden, "1-golden-front");
await golden.press("back");

const night = await open(NIGHT);
await shot(night, "2-night-front");
await night.press("back");

// The preview: its first frame, then the sunrise climbing, then full dawn.
const pv = await open(GOLDEN);
await pv.press("start");
await pv.flush();
await shot(pv, "3-preview-0s");
await pv.advance(4500);
await pv.flush();
await shot(pv, "4-preview-4s");
await pv.advance(4500);
await pv.flush();
await shot(pv, "5-preview-9s");
await pv.advance(5000);
await pv.flush();
await shot(pv, "6-preview-14s");
await pv.press("back");

const lamp = await open(GOLDEN);
await lamp.up();
await lamp.flush();
await lamp.press("ok");
await lamp.flush();
await shot(lamp, "7-lamp-settle");
lamp.screenshot("back", path.join(OUT, "8-back.png"), { scale: 4 });
await lamp.press("back");

console.log("wrote", fs.readdirSync(OUT).sort().join(" "));
