// The core logic: the sun's position against published sunrise times, and the sky's colour against PROJECT.md's
// table. Eight focused tests over one pure module (src/core.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const APP_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SRC = fs.readFileSync(path.join(APP_DIR, "src/core.ts"), "utf8");
const JS = ts.transpileModule(SRC, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;
const X = {};
new Function("exports", JS)(X);
const { sunPosition, elevationAt, sunDay, solarNoon, skyStops, skyRows, skyPixels, lab, labOf, rgbFromLab, led, SKY, MIN_LEVEL, MIN_CHANNEL } = X;
const SKY_ELS = SKY.map((k) => k.el);

const MIN = 60_000;
const minutes = (a, b) => Math.abs(a - b) / MIN;

// 1. The positional equations against published times: three cities on three dates, each within 2 minutes.
const REFERENCE = [
  { place: "London", lat: 51.5074, lon: -0.1278, date: "2026-06-21", rise: "03:43:04", set: "20:21:36" },
  { place: "New York", lat: 40.7128, lon: -74.006, date: "2026-03-20", rise: "10:58:47", set: "23:08:02" },
  { place: "Sydney", lat: -33.8688, lon: 151.2093, date: "2026-12-08", rise: "2026-12-07T18:36:59Z", set: "2026-12-08T08:56:44Z" },
];
for (const c of REFERENCE) {
  test(`sunrise and sunset at ${c.place} on ${c.date} are within 2 minutes of the published times`, () => {
    const day = sunDay(Date.parse(`${c.date}T12:00:00Z`), c.lat, c.lon, 0);
    const at = (s) => (s.length > 8 ? Date.parse(s) : Date.parse(`${c.date}T${s}Z`));
    assert.ok(minutes(day.rise, at(c.rise)) < 2, `sunrise ${new Date(day.rise).toISOString()} vs ${c.rise}`);
    assert.ok(minutes(day.set, at(c.set)) < 2, `sunset ${new Date(day.set).toISOString()} vs ${c.set}`);
  });
}

// 2. The sun peaks at solar noon, and the -0.833 crossing is where the horizon is.
test("the sun peaks at solar noon and sits on the horizon at its rise and set", () => {
  const day = sunDay(Date.parse("2026-06-21T12:00:00Z"), 51.5074, -0.1278, 0);
  assert.ok(Math.abs(elevationAt(day.noon, 51.5074, -0.1278) - day.noonElevation) < 1e-6);
  for (const t of [day.rise, day.set]) assert.ok(Math.abs(elevationAt(t, 51.5074, -0.1278) + 0.833) < 0.05);
  // Nothing in the day is higher than noon.
  for (let q = 0; q < 96; q++) assert.ok(elevationAt(solarNoon(day.noon, 51.5074, -0.1278, 0) - 43_200_000 + q * 900_000, 51.5074, -0.1278) <= day.noonElevation + 0.05);
});

// 3. Polar summer: no crossing at all, and a real height.
test("a polar summer day has no sunrise and no sunset, and the sun is high at noon", () => {
  const day = sunDay(Date.parse("2026-06-21T12:00:00Z"), 69.6492, 18.9553, 0);
  assert.equal(day.rise, null);
  assert.equal(day.set, null);
  assert.ok(day.noonElevation > 40);
});

// 4. The sky's key points are the documented table, ordered by the sun's height.
test("the sky has a key point per part of the day, in order of the sun's height", () => {
  // The table is ordered by the sun's height, and the two highest keys are both a deep blue zenith.
  for (let i = 1; i < 10; i++) assert.ok(SKY_ELS[i] > SKY_ELS[i - 1], `key ${i} out of order`);
  // From the golden hour down the zenith darkens the whole way to night.
  let last = Infinity;
  for (const el of [18, 5, 0, -2, -5, -9, -12, -18]) {
    const L = skyStops(el)[0][0];
    assert.ok(L < last + 0.001, `the zenith brightens going down at ${el}`);
    last = L;
  }
  // Night is near black, noon is a real blue, sunset is warm on the horizon.
  const night = rgbFromLab(skyStops(-18)[0]);
  assert.ok(((night >> 16) & 255) < 14 && (night & 255) < 40, "the night zenith is nearly off");
  const noon = rgbFromLab(skyStops(50)[0]);
  assert.ok((noon & 255) > ((noon >> 16) & 255) + 40, "the noon zenith is blue");
  const sunset = rgbFromLab(skyStops(-1)[2]);
  assert.ok(((sunset >> 16) & 255) > (sunset & 255) + 60, "the sunset horizon is warm");
});

// 5. OKLab never leaves the hue arc; an RGB mix does.
test("OKLab interpolation stays between two sky colours where an RGB mix does not", () => {
  const chroma = (c) => Math.hypot(c[1], c[2]);
  const hue = (c) => (Math.atan2(c[2], c[1]) * 180) / Math.PI;
  const arc = (a, b) => {
    const d = Math.abs(hue(a) - hue(b)) % 360;
    return d > 180 ? 360 - d : d;
  };
  // Violet into orange red: the pair the rule exists for.
  const a = lab("#18105C");
  const b = lab("#FF4A1C");
  const okMid = [0, 1, 2].map((i) => (a[i] + b[i]) / 2);
  const rgbA = parseInt("18105C", 16);
  const rgbB = parseInt("FF4A1C", 16);
  const rgbMid = labOf(
    (Math.round((((rgbA >> 16) & 255) + ((rgbB >> 16) & 255)) / 2) << 16) |
      (Math.round((((rgbA >> 8) & 255) + ((rgbB >> 8) & 255)) / 2) << 8) |
      Math.round(((rgbA & 255) + (rgbB & 255)) / 2),
  );
  // The OKLab midpoint keeps the hue and the lightness; the RGB one dips darker and off the arc.
  assert.ok(Math.max(arc(okMid, a), arc(okMid, b)) - arc(a, b) < 6, "the OKLab hue stays on the arc");
  assert.ok(rgbMid[0] < okMid[0], "the RGB mix is the darker one");
  assert.ok(chroma(okMid) > 0.05, "and it keeps its colour");
});

// 6. Sixteen rows, top to bottom, the horizon at the bottom.
test("the sky is 16 rows with the horizon at the bottom and the zenith at the top", () => {
  const rows = skyRows(20);
  assert.equal(rows.length, 16);
  assert.ok(rows[15][0] > rows[0][0], "the horizon is brighter than the zenith by day");
  // Stepping down is monotonic: no banding that goes back up.
  for (let y = 1; y < 16; y++) assert.ok(rows[y][0] >= rows[y - 1][0] - 0.001, `row ${y}`);
});

// 7. The LED floor: a dark sky is visible and steady, and black stays black.
test("the LED output never sits under the floor and never flickers a channel on and off", () => {
  for (const el of [-18, -12, -6, 0, 10, 40]) {
    for (const px of skyPixels(el)) {
      if (px === 0) continue;
      const top = Math.max((px >> 16) & 255, (px >> 8) & 255, px & 255);
      assert.ok(top >= MIN_LEVEL, `a lit pixel at ${el} is ${top}, under ${MIN_LEVEL}`);
      for (const shift of [16, 8, 0]) {
        const v = (px >> shift) & 255;
        assert.ok(v === 0 || v >= MIN_CHANNEL, `at ${el} a channel is ${v}, in the noise floor`);
      }
    }
  }
  assert.equal(led(0), 0, "black stays black");
});

// 8. The whole day is a smooth ramp: no jump in brightness between one minute and the next.
test("the sky's total brightness moves smoothly through a whole day", () => {
  const total = (el) => skyPixels(el).reduce((n, p) => n + ((p >> 16) & 255) + ((p >> 8) & 255) + (p & 255), 0);
  const worst = Math.max(...[-16, -12, -8, -4, 0, 4, 8, 12, 20, 40].map((el) => Math.abs(total(el) - total(el + 0.5))));
  assert.ok(worst < 900, `a half degree of sun moves the front by ${worst}`);
  assert.ok(total(40) > total(0), "noon is brighter than sunset");
  assert.ok(total(0) > total(-16), "sunset is brighter than night");
});
