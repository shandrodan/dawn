// A quick look at the app under mockbar: start it, print what it drew, save a screenshot.
// Run: node tools/look.mjs [--settings k=v ...] [--at ISO] [--step ms ...]
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createBar } from "../../../tools/mockbar/index.mjs";

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** mockbar rebuilds without --bundle, which leaves ES imports in main.js: bundle first, then load it as it is. */
export function prebuild() {
  execFileSync(path.join(APP_DIR, "node_modules", ".bin", "busy-cli"), ["build", "--bundle", "--emit", "dir"], {
    cwd: APP_DIR,
    stdio: "pipe",
  });
}
prebuild();

const args = process.argv.slice(2);
const settings = {};
let at = "2026-12-08T12:00:00Z";
const steps = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--settings") settings[args[++i]] = args[++i];
  else if (args[i] === "--at") at = args[++i];
  else if (args[i] === "--step") steps.push(Number(args[++i]));
}

const bar = createBar({ appDir: APP_DIR, settings, startTime: Date.parse(at), verbose: true });
await bar.start();
await bar.flush();
for (const ms of steps) {
  await bar.advance(ms);
  await bar.flush();
}
console.log("alive", bar.alive());
console.log("logs", bar.logs);
console.log("front elements", bar.elements("front").length, "back", bar.elements("back").length);
for (const e of bar.elements("front")) console.log(" front", e.id, e.type, e.x, e.y, (e.data ?? "").split("\n")[1]);
for (const e of bar.elements("back")) console.log(" back ", e.id, e.type, JSON.stringify(e.text ?? ""), e.x, e.y, e.font ?? "");
bar.screenshot("front", path.join(APP_DIR, "screenshots/tmp-front.png"), { scale: 8 });
bar.screenshot("back", path.join(APP_DIR, "screenshots/tmp-back.png"), { scale: 4 });
