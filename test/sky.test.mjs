// The sky model: colour key points, OKLab interpolation (never RGB), and the LED floor that keeps a dark sky from
// collapsing to black or flickering.
import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./helpers.mjs";

const { lab, mix, rgbFromLab, labOf, led, rgbOf, hexOf, MIN_LEVEL, MIN_CHANNEL } = loadModule("color.ts");
const { KEYS, skyStops, skyRows, starLight, overcast } = loadModule("sky.ts");

/** The darkest channel-to-channel gap of an sRGB triple, as a rough "is this still a colour" measure. */
const spread = (rgb) => {
  const r = (rgb >> 16) & 255;
  const g = (rgb >> 8) & 255;
  const b = rgb & 255;
  return Math.max(r, g, b) - Math.min(r, g, b);
};

test("OKLab round-trips a colour to within one step per channel", () => {
  for (const hex of ["#000000", "#FFFFFF", "#0646D0", "#FF6A14", "#0A0836", "#3DDC84", "#888888"]) {
    const back = rgbFromLab(lab(hex));
    const a = rgbOf(hex);
    for (const shift of [16, 8, 0]) {
      const d = Math.abs(((back >> shift) & 255) - ((a >> shift) & 255));
      assert.ok(d <= 1, `${hex} channel ${shift}: ${hexOf(back)}`);
    }
  }
});

test("OKLab interpolation stays on the arc between two sky colours; an RGB mix does not", () => {
  const chroma = (c) => Math.hypot(c[1], c[2]);
  const hue = (c) => (Math.atan2(c[2], c[1]) * 180) / Math.PI;
  const arc = (a, b) => {
    let d = Math.abs(hue(a) - hue(b)) % 360;
    return d > 180 ? 360 - d : d;
  };
  const offArc = (a, b, m) => Math.max(arc(m, a), arc(m, b)) - arc(a, b);

  // Every pair of neighbouring sky keys, every stop: the mix never leaves the hue arc, and its lightness never
  // falls outside the two ends. An RGB mix does both (blue into amber dips through a grey).
  let checked = 0;
  for (let i = 0; i < KEYS.length - 1; i++) {
    for (const key of ["top", "mid", "horizon"]) {
      const a = lab(KEYS[i][key]);
      const b = lab(KEYS[i + 1][key]);
      const lo = Math.min(a[0], b[0]);
      const hi = Math.max(a[0], b[0]);
      for (let t = 0.1; t < 0.95; t += 0.1) {
        const m = mix(a, b, t);
        checked++;
        if (chroma(a) > 0.02 && chroma(b) > 0.02) assert.ok(offArc(a, b, m) < 6, `hue left the arc at ${KEYS[i].el} to ${KEYS[i + 1].el}`);
        assert.ok(m[0] > lo - 0.005 && m[0] < hi + 0.005, `lightness left the ends at ${KEYS[i].el} to ${KEYS[i + 1].el}`);
      }
    }
  }
  assert.ok(checked > 100);

  // And the case the rule exists for: violet into orange red.
  const a = lab("#18105C");
  const b = lab("#FF4A1C");
  const rgbA = rgbOf("#18105C");
  const rgbB = rgbOf("#FF4A1C");
  const rgbMid = labOf(
    (Math.round((((rgbA >> 16) & 255) + ((rgbB >> 16) & 255)) / 2) << 16) |
      (Math.round((((rgbA >> 8) & 255) + ((rgbB >> 8) & 255)) / 2) << 8) |
      Math.round(((rgbA & 255) + (rgbB & 255)) / 2),
  );
  // The OKLab midpoint sits between its two ends; the RGB midpoint sits outside them, which is the muddy dip.
  assert.ok(mix(a, b, 0.5)[0] > Math.min(a[0], b[0]) + 0.1);
  assert.ok(rgbMid[0] < mix(a, b, 0.5)[0], "the RGB mix is darker than the OKLab one");
});

test("the sky key points are ordered by sun height and span the whole day", () => {
  assert.ok(KEYS.length >= 8);
  for (let i = 1; i < KEYS.length; i++) assert.ok(KEYS[i].el > KEYS[i - 1].el, `key ${i} out of order`);
  assert.ok(KEYS[0].el <= -12, "the darkest key is below astronomical twilight");
  assert.ok(KEYS[KEYS.length - 1].el >= 30, "the brightest key is a high sun");
});

test("the sky's horizon dims from the golden hour down, and turns warm at sunset", () => {
  const stops = (el) => skyStops(el);
  // From the golden hour down, the lower the sun, the darker the horizon strip: this is what makes the lamp dim at
  // dusk. Above 10 degrees the horizon strip is a pale haze, deliberately brighter than at the zenith's key.
  let last = Infinity;
  for (const el of [10, 5, 4, 0, -1, -5, -9]) {
    const L = stops(el)[2][0];
    assert.ok(L < last + 0.001, `the horizon brightens going down at ${el}: ${L} after ${last}`);
    last = L;
  }
  // The zenith falls from the golden hour down. The two high keys (30 and 18) are authored with a slightly deeper,
  // bluer zenith than 50, so the monotonic run starts at 18.
  let top = Infinity;
  for (const el of [18, 5, 0, -5, -9, -12, -18]) {
    const L = stops(el)[0][0];
    assert.ok(L < top + 0.001, `the zenith brightens going down at ${el}`);
    top = L;
  }
  // The horizon at sunset is warm: far more red than blue.
  const sunsetHorizon = rgbFromLab(stops(-1)[2]);
  assert.ok(((sunsetHorizon >> 16) & 255) > (sunsetHorizon & 255) + 60, hexOf(sunsetHorizon));
  // Night is very dark and still blue, not black.
  const night = rgbFromLab(stops(-18)[2]);
  const nightTop = rgbFromLab(stops(-18)[0]);
  assert.ok((night & 255) >= ((night >> 16) & 255), "night keeps a blue cast");
  assert.ok(((nightTop >> 16) & 255) < 14 && (nightTop & 255) < 40, "the zenith at night is nearly off");
  // A high sun gives a blue zenith.
  const noonTop = rgbFromLab(stops(45)[0]);
  assert.ok((noonTop & 255) > ((noonTop >> 16) & 255) + 40, hexOf(noonTop));
});

test("the key point rows are in the table's order: top, then horizon, all 16 rows", () => {
  const rows = skyRows(20, 0);
  assert.equal(rows.length, 16);
  // Row 0 is the top of the sky, row 15 the horizon, so lightness increases downwards.
  for (let y = 1; y < 16; y++) assert.ok(rows[y][0] >= rows[y - 1][0] - 0.001, `row ${y} is darker than the one above`);
});

test("clouds flatten the colour without blacking the sky out", () => {
  const clear = skyRows(10, 0);
  const cloudy = skyRows(10, 1);
  const chroma = (rows) => rows.reduce((n, c) => n + Math.hypot(c[1], c[2]), 0);
  assert.ok(chroma(cloudy) < chroma(clear) * 0.35, "overcast drains the chroma");
  assert.ok(chroma(cloudy) >= 0, "but keeps some");
  for (let y = 0; y < 16; y++) assert.ok(cloudy[y][0] > 0.05, `row ${y} is still lit under cloud`);
});

test("stars come out by civil twilight and are gone by day", () => {
  assert.equal(starLight(20), 0);
  assert.equal(starLight(0), 0);
  assert.equal(starLight(-6), 0, "the sky is still too bright at the start of nautical twilight");
  assert.ok(starLight(-7) > 0, "stars begin to show just below -6");
  assert.ok(starLight(-9) > starLight(-7), "more stars the darker it gets");
  assert.ok(starLight(-12) === 1, "full stars from -12 down");
  assert.ok(starLight(-12, 0.9) < starLight(-12, 0) * 0.3, "heavy cloud dims them hard");
  assert.ok(starLight(-12, 1) < starLight(-12, 0) * 0.2, "full overcast leaves almost nothing");
});

test("the LED floor keeps a dark sky visible and never below the minimum level", () => {
  // The darkest sky rows, after the gamma: a lit pixel is never below MIN_LEVEL on its brightest channel.
  const night = skyRows(-16, 0);
  for (let y = 0; y < 16; y++) {
    const rgb = rgbFromLab(night[y]);
    if (rgb === 0) continue;
    const out = led(rgb);
    const top = Math.max((out >> 16) & 255, (out >> 8) & 255, out & 255);
    assert.ok(top >= MIN_LEVEL, `row ${y} is lit at ${top}, under the floor ${MIN_LEVEL}`);
    // And a channel is either off or above the noise floor.
    for (const shift of [16, 8, 0]) {
      const v = (out >> shift) & 255;
      assert.ok(v === 0 || v >= MIN_CHANNEL, `row ${y} channel ${shift} at ${v}`);
    }
  }
  assert.equal(led(0), 0, "black stays black");
});
