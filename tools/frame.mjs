// Saves one frame from mockbar at a chosen instant, with the whole app running: the check and screenshot tool.
// Run: node tools/frame.mjs --at 2026-12-08T07:20:00Z --lat 51.51 --lon -0.13 --off 0 --name golden
//      [--armed] [--press start] [--wait 4000] [--scale 8]
import path from "node:path";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createBar } from "../../../tools/mockbar/index.mjs";
import { prebuild } from "../test/helpers.mjs";
import { measure, touchesEdge } from "./measure.mjs";

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function args(argv) {
  const out = { flags: new Set(), opts: {} };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const key = argv[i].slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) out.opts[key] = argv[++i];
      else out.flags.add(key);
    }
  }
  return out;
}

/** A bar at one instant, its place pinned through localStorage so no network is needed for the check. */
export async function openAt({ at, lat = 51.51, lon = -0.13, off = 0, name = "LONDON", settings = {}, net, localStorage }) {
  const place = `${name}|${lat}|${lon}|${off}|ip`;
  return createBar({
    appDir: APP_DIR,
    startTime: Date.parse(at),
    settings,
    localStorage: { "dawn.place": place, ...(localStorage ?? {}) },
    net: net ?? (async () => {
      throw new TypeError("socket error");
    }),
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { opts, flags } = args(process.argv.slice(2));
  prebuild();
  const at = opts.at ?? "2026-12-08T12:00:00Z";
  const bar = await openAt({
    at,
    lat: Number(opts.lat ?? 51.51),
    lon: Number(opts.lon ?? -0.13),
    off: Number(opts.off ?? 0),
    name: opts.place ?? "LONDON",
    settings: opts.armed ? { wake_time: opts.wake ?? "07:00" } : {},
  });
  await bar.start();
  await bar.flush();
  if (flags.has("armed")) {
    await bar.press("ok", { hold: 800 });
    await bar.flush();
  }
  if (opts.press) {
    for (const key of opts.press.split(",")) {
      const [k, hold] = key.split(":");
      await bar.press(k, hold ? { hold: Number(hold) } : {});
      await bar.flush();
    }
  }
  if (opts.wait) {
    await bar.advance(Number(opts.wait));
    await bar.flush();
  }
  const name = opts.name ?? "frame";
  const scale = Number(opts.scale ?? 8);
  const front = path.join(APP_DIR, `screenshots/${name}-front.png`);
  const back = path.join(APP_DIR, `screenshots/${name}-back.png`);
  bar.screenshot("front", front, { scale });
  bar.screenshot("back", back, { scale: Math.min(scale, 4) });
  const frontPng = path.join(APP_DIR, `screenshots/${name}-front@1x.png`);
  bar.screenshot("front", frontPng, { scale: 1 });
  const m = measure(await import("node:fs").then((fs) => fs.readFileSync(frontPng)));
  console.log(name, "lit", m.lit, `(${((m.lit / m.total) * 100).toFixed(1)}%)`, "colours", m.colors, "brightest", m.brightest);
  console.log("edges", touchesEdge(await import("node:fs").then((fs) => fs.readFileSync(frontPng))) ?? "clean");
  for (const e of bar.elements("back")) console.log(" back", e.id, JSON.stringify(e.text ?? ""), e.font ?? "", e.x, e.y);
  writeFileSync(path.join(APP_DIR, "screenshots/.last.json"), JSON.stringify(bar.logs, null, 2));
}
