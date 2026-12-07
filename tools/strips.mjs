// The worst column-strip count over a whole day at several latitudes, so the frame's strip budget is measured not guessed.
import { loadModule } from "../test/helpers.mjs";

const { renderScene, toStrips } = loadModule("render.ts");
const { sunDay, elevationAt } = loadModule("sun.ts");
const W = 72;

const places = [
  ["London", 51.51, -0.13],
  ["Tromso", 69.65, 18.96],
  ["Singapore", 1.35, 103.82],
  ["Sydney", -33.87, 151.21],
];

let worst = { n: 0 };
const day = Date.parse("2026-06-21T00:00:00Z");
for (const [name, lat, lon] of places) {
  for (let q = 0; q < 96; q++) {
    const t = day + q * 15 * 60_000;
    const el = elevationAt(t, lat, lon);
    const d = sunDay(t, lat, lon, 0);
    const body = el > -1.2
      ? { kind: "sun", x: Math.round(2 + 67 * Math.max(0, Math.min(1, (t - (d.rise ?? t)) / Math.max(1, (d.set ?? t) - (d.rise ?? t))))), y: Math.round(13 - Math.max(0, Math.min(62, el)) / 62 * 11) }
      : { kind: "moon", x: 30, y: 6, phase: 0.5, south: lat < 0 };
    for (const armed of [false, true]) {
      for (const reveal of [undefined, 9]) {
        const px = renderScene({ elevation: el, cloud: 0, stars: Math.max(0, Math.min(1, (-6 - el) / 6)), body, armed, reveal });
        const n = toStrips(px).length;
        if (n > worst.n) worst = { n, name, t: new Date(t).toISOString(), el: el.toFixed(1), armed, reveal };
      }
    }
  }
}
console.log("worst", worst);

// And the sunrise and the lamp, which have their own colours.
let riseWorst = 0;
for (let u = 0; u <= 1; u += 0.02) {
  const el = -13 + 25 * (1 - Math.pow(1 - u, 2.2));
  const px = renderScene({ elevation: el, cloud: 0, stars: 0, body: { kind: "rise" }, armed: false, reveal: Math.round(u * 16) });
  riseWorst = Math.max(riseWorst, toStrips(px).length);
}
console.log("rise worst strips", riseWorst);
let lampWorst = 0;
for (let v = 0; v <= 100; v += 5) {
  for (const el of [-8, 0, 8, 25, 50]) {
    const px = renderScene({ elevation: el, cloud: 0, stars: 0, body: { kind: "sun", x: 40, y: 9 }, armed: true, meter: v });
    lampWorst = Math.max(lampWorst, toStrips(px).length);
  }
}
console.log("lamp worst strips", lampWorst);
void W;
