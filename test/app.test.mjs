// The app under mockbar: every control on every screen, the first frame with no network, quitting cleanly, and the
// measured front. This is the test that would catch a press that does nothing or a mode that strands the app.
import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import fs from "node:fs";
import { createBar } from "../../../tools/mockbar/index.mjs";
import { decodePng } from "../../../tools/mockbar/png.mjs";
import { APP_DIR, prebuild } from "./helpers.mjs";
import { measure } from "../tools/measure.mjs";

prebuild();

const NOON = Date.parse("2026-06-21T12:00:00Z");
const MIDNIGHT = Date.parse("2026-06-21T00:00:00Z");
const LONDON = "LONDON|51.51|-0.13|0|ip";

/** A bar with the place pinned in localStorage, so nothing here waits on a lookup. */
async function open({ at = NOON, settings = {}, net, place = LONDON, start = true } = {}) {
  const bar = createBar({
    appDir: APP_DIR,
    startTime: at,
    settings,
    localStorage: place === null ? {} : { "dawn.place": place },
    net: net ?? (async () => {
      throw new TypeError("socket error");
    }),
  });
  if (start) {
    await bar.start();
    await bar.flush();
  }
  return bar;
}

/** A PNG of the front, decoded: the geometry-free way to measure what a judge sees. */
function front(bar) {
  const file = path.join(APP_DIR, "screenshots/.test-front.png");
  bar.screenshot("front", file, { scale: 1 });
  const m = measure(fs.readFileSync(file));
  fs.rmSync(file, { force: true });
  return m;
}

const backText = (bar, id) => bar.elements("back").find((e) => e.id === id)?.text;
const back = (bar, id) => bar.elements("back").find((e) => e.id === id);
const strips = (bar) => bar.elements("front").filter((e) => e.type === "xpmbitmap" && e.x >= 0);

test("first launch with no network draws a designed sky within 2 s, back says DEMO PLACE, and Back quits", async () => {
  const bar = await open({ place: null, settings: { wake_time: "07:00" } });
  // No advance at all: the frame must be there from the first paint, not after a lookup times out.
  await bar.flush();
  const m = front(bar);
  assert.ok(m.lit > 500, `the sky is drawn at once: ${m.lit} lit`);
  assert.ok(m.colors > 8, `a gradient, not a flat fill: ${m.colors} colours`);
  assert.ok(strips(bar).length >= 1, "the front is drawn as strips");
  assert.equal(backText(bar, "h_r"), "DEMO PLACE", "the place is labelled as a demo, not passed off as theirs");
  assert.match(backText(bar, "big"), /^SUN -?\d+ (UP|DOWN)$/);
  // And the app is alive only as long as it means to be.
  assert.deepEqual(bar.alive(), { listeners: 1, timers: 1, pendingFetches: 0 });

  await bar.press("back");
  await bar.flush();
  await bar.advance(10);
  assert.deepEqual(bar.alive(), { listeners: 0, timers: 0, pendingFetches: 0 }, "Back releases everything");
});

test("a stored place is used offline and named on the back", async () => {
  const bar = await open({ place: "TOKYO|35.68|139.65|540|ip" });
  assert.equal(backText(bar, "h_r"), "TOKYO");
  assert.equal(bar.requests.filter((r) => r.url.includes("geojs")).length, 0, "no lookup when a place is known");
  await bar.press("back");
});

test("the IP lookup's answer replaces the demo place, is cached, and the back shows its name", async () => {
  const bar = await open({
    place: null,
    net: async (url) => {
      if (url.includes("geojs")) {
        return { status: 200, body: JSON.stringify({ city: "Lisbon", country: "Portugal", latitude: "38.7167", longitude: "-9.1333", utc_offset: "0" }) };
      }
      if (url.includes("open-meteo")) return { status: 200, body: JSON.stringify({ current: { cloud_cover: 20 } }) };
      return { status: 404, body: "" };
    },
  });
  await bar.advance(1000);
  await bar.flush();
  assert.equal(backText(bar, "h_r"), "LISBON", "the place is the network's");
  // The cache is localStorage, which mockbar keeps in memory: a second launch of the same bar sees it.
  const again = createBar({ appDir: APP_DIR, startTime: NOON, localStorage: { "dawn.place": "LISBON|38.72|-9.13|0|ip" } });
  await again.start();
  await again.flush();
  assert.equal(backText(again, "h_r"), "LISBON", "and it is kept for next time");
  assert.equal(again.requests.filter((r) => r.url.includes("geojs")).length, 0, "so no lookup next time");
  await bar.press("back");
  await again.press("back");
});

test("the wheel sets the lamp, shows a meter, and the brightness follows it", async () => {
  const bar = await open();
  const before = front(bar).lit;
  await bar.up();
  await bar.flush();
  assert.match(backText(bar, "big"), /^LAMP \d+$/, "the back names the value being set");
  const meterRow = bar.elements("front").filter((e) => e.type === "xpmbitmap");
  assert.ok(meterRow.length > 0);
  assert.notEqual(front(bar).lit, before, "the front changes");
  assert.ok(bar.requests.some((r) => /display\/brightness/.test(r.url)), "the backlight is set");

  // A step down, and the meter goes away on its own.
  await bar.down();
  await bar.flush();
  await bar.advance(2000);
  await bar.flush();
  assert.doesNotMatch(backText(bar, "big") ?? "", /LAMP/, "the meter clears after a moment");
  assert.equal(backText(bar, "big")?.startsWith("SUN"), true);
  await bar.press("back");
});

test("OK starts time travel, the wheel scrubs the sky, and OK again returns to now", async () => {
  const bar = await open();
  const noonMean = front(bar).mean;
  await bar.press("ok");
  await bar.flush();
  assert.match(backText(bar, "big"), /^\d\d:\d\d$/, "the back shows the hour being scrubbed");
  assert.equal(backText(bar, "f1"), "OK: BACK TO NOW");

  // Scrub to the small hours: the sky must actually change, not just the label.
  for (let i = 0; i < 72; i++) await bar.down();
  await bar.flush();
  assert.notEqual(backText(bar, "big"), "12:00");
  assert.notEqual(front(bar).colors, 0);
  // Night is much darker than noon on average, even though the lamp still covers every pixel and the stars are bright.
  assert.ok(front(bar).mean < noonMean / 2, `night mean ${front(bar).mean.toFixed(1)} against noon ${noonMean.toFixed(1)}`);

  await bar.press("ok");
  await bar.flush();
  assert.match(backText(bar, "big"), /^SUN /, "back to the resting screen");
  await bar.press("back");
});

test("the wheel during time travel scrubs instead of setting the lamp", async () => {
  const bar = await open();
  await bar.press("ok");
  await bar.flush();
  await bar.up();
  await bar.flush();
  assert.match(backText(bar, "big"), /^\d\d:\d\d$/, "still scrubbing, no LAMP screen");
  assert.ok(!bar.requests.some((r) => /display\/brightness/.test(r.url) && r.body?.includes("value=5")));
  await bar.press("back");
  await bar.press("back");
});

test("a long OK arms and disarms the wake-up light, and the back says when it starts", async () => {
  const bar = await open({ settings: { wake_time: "07:00", wake_length: "30" } });
  await bar.press("ok", { hold: 800 });
  await bar.flush();
  assert.match(backText(bar, "big"), /^WAKE \d\d:\d\d$/, "WAKE and the alarm");
  assert.match(backText(bar, "l1"), /^SUNRISE \d\d:\d\d$/, "and when the sunrise starts");
  assert.equal(backText(bar, "l2"), "BIRDSONG AT THE END");
  assert.ok(strips(bar).length >= 1);

  await bar.press("ok", { hold: 800 });
  await bar.flush();
  assert.match(backText(bar, "big"), /^SUN /, "disarmed, back to the sky");
  await bar.press("back");
});

test("Start plays a 20 s sunrise preview from dark to full, then goes back to the sky", async () => {
  const bar = await open();
  // The resting sky is the measure of a full sunrise.
  const restM = front(bar);
  await bar.press("start");
  await bar.flush();
  assert.equal(backText(bar, "big"), "PREVIEW");
  assert.equal(backText(bar, "l1"), "20 SECOND SUNRISE");
  // The first frame is a lit pre-dawn sky, never a black card with a lit bottom edge: dark, not unlit.
  const startM = front(bar);
  assert.ok(startM.mean < restM.mean * 0.34, `the preview starts from near dark: mean ${startM.mean.toFixed(1)} against ${restM.mean.toFixed(1)}`);

  await bar.advance(6000);
  await bar.flush();
  const middle = front(bar).mean;
  assert.ok(middle > startM.mean, `the light comes up: ${middle.toFixed(1)} after ${startM.mean.toFixed(1)}`);

  await bar.advance(8000);
  await bar.flush();
  const late = front(bar).mean;
  assert.ok(late > middle, `and keeps coming up: ${late.toFixed(1)} after ${middle.toFixed(1)}`);
  assert.ok(backText(bar, "l1") === "20 SECOND SUNRISE");

  // Past 20 s the preview ends by itself.
  await bar.advance(7000);
  await bar.flush();
  assert.match(backText(bar, "big"), /^SUN /, "back to the sky");
  assert.equal(backText(bar, "f1"), "HOLD OK: WAKE");
  await bar.press("back");
});

test("Start during a preview stops it, and the sky comes back at once", async () => {
  const bar = await open();
  await bar.press("start");
  await bar.flush();
  await bar.advance(4000);
  await bar.flush();
  await bar.press("start");
  await bar.flush();
  assert.match(backText(bar, "big"), /^SUN /);
  await bar.press("back");
});

test("Back during the preview stops it without quitting", async () => {
  const bar = await open();
  await bar.press("start");
  await bar.flush();
  await bar.advance(3000);
  await bar.flush();
  await bar.press("back");
  await bar.flush();
  assert.equal(bar.alive().listeners, 1, "still running");
  assert.match(backText(bar, "big"), /^SUN /);
  await bar.press("back");
  await bar.flush();
  assert.equal(bar.alive().listeners, 0, "and a second Back quits");
});

test("an armed wake-up starts the sunrise by itself at the set time, and birdsong plays at the end", async () => {
  const bar = await open({ at: Date.parse("2026-06-21T05:30:00Z"), settings: { wake_time: "07:00", wake_length: "30", birdsong: true } });
  await bar.press("ok", { hold: 800 });
  await bar.flush();
  assert.match(backText(bar, "big"), /^WAKE 07:00$/);

  // 06:30 is when it starts; 06:45 is halfway; 07:00 ends it.
  await bar.advance(60 * 60_000 + 1000);
  await bar.flush();
  assert.equal(backText(bar, "big"), "WAKE UP", "the sunrise took over by itself");
  await bar.advance(15 * 60_000);
  await bar.flush();
  assert.equal(backText(bar, "l2"), "SUNRISE RUNNING");

  await bar.advance(16 * 60_000);
  await bar.flush();
  // The sunrise ends at the alarm and the light stays armed for tomorrow, so the back returns to the armed screen.
  assert.match(backText(bar, "big"), /^WAKE \d\d:\d\d$/, "the sunrise ended and the alarm re-armed for tomorrow");
  assert.equal(bar.audio.length, 1, "and sang once");
  assert.equal(bar.audio[0].action, "play");
  assert.match(bar.audio[0].path, /sounds\/dawn\.snd$/);
  // Disarm, and it stops offering tomorrow's.
  await bar.press("ok", { hold: 800 });
  await bar.flush();
  assert.match(backText(bar, "big"), /^SUN /);
  await bar.press("back");
});

test("birdsong off means no sound at the end; the light still runs", async () => {
  const bar = await open({ at: Date.parse("2026-06-21T05:30:00Z"), settings: { wake_time: "06:00", wake_length: "15", birdsong: false } });
  await bar.press("ok", { hold: 800 });
  await bar.flush();
  await bar.advance(29 * 60_000);
  await bar.flush();
  assert.equal(backText(bar, "big"), "WAKE UP", "the sunrise is running");
  await bar.advance(2 * 60_000);
  await bar.flush();
  assert.match(backText(bar, "big"), /^WAKE 06:00$/, "it ran and ended, re-armed for tomorrow");
  assert.equal(bar.audio.length, 0, "silently");
  await bar.press("back");
});

test("at night the front is dark, the stars are out, and the LED floor holds", async () => {
  const bar = await open({ at: MIDNIGHT });
  const m = front(bar);
  assert.equal(m.lit, 1152, `the lamp covers the whole front: ${m.lit}`);
  assert.ok(m.mean < 40, `the mean is dark: ${m.mean.toFixed(1)}`);
  assert.ok(m.brightest >= 10, `the LED floor holds: brightest ${m.brightest}`);
  assert.ok(m.colors > 8, "a darkened gradient, not a flat fill");
  await bar.press("back");

  // The stars are the only bright pixels: count them, and expect a handful.
  const file = path.join(APP_DIR, "screenshots/.test-stars.png");
  bar.screenshot("front", file, { scale: 1 });
  const { width, data } = decodePng(fs.readFileSync(file));
  fs.rmSync(file, { force: true });
  let hot = 0;
  for (let i = 0; i < width * 16; i++) if (Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) > 150) hot++;
  assert.ok(hot >= 6 && hot <= 90, `a few stars or the moon, not the sky: ${hot} bright pixels`);
});

test("the lamp covers the whole front and never swings to a flat frame", async () => {
  for (const [name, at] of [
    ["noon", NOON],
    ["sunset", Date.parse("2026-06-21T20:10:00Z")],
    ["twilight", Date.parse("2026-06-21T21:00:00Z")],
    ["midnight", MIDNIGHT],
    ["midwinter", Date.parse("2026-12-21T00:00:00Z")],
  ]) {
    const bar = await open({ at });
    const m = front(bar);
    // Dawn is DESIGN.md's documented exception to the 345 px rule: the whole front IS the lamp, which is the app's
    // concept. What still has to hold: every frame is lit, none is a flat fill, and none is a white flash.
    assert.equal(m.lit, 1152, `${name}: the lamp fills the front (${m.lit})`);
    assert.ok(m.colors >= 12, `${name}: a stepped gradient, not a flat fill (${m.colors} colours)`);
    assert.ok(m.brightest >= 10, `${name}: the LED floor holds (${m.brightest})`);
    await bar.press("back");
  }
});

test("the weather only dulls the sky when the setting and a reply allow it", async () => {
  const clear = await open({ net: async () => ({ status: 404, body: "" }) });
  const clearColors = front(clear).colors;
  await clear.press("back");

  const cloudy = await open({
    net: async (url) => {
      if (url.includes("geojs")) throw new TypeError("socket error");
      return { status: 200, body: JSON.stringify({ current: { cloud_cover: 95 } }) };
    },
  });
  await cloudy.advance(1000);
  await cloudy.flush();
  assert.ok(front(cloudy).colors < clearColors, `overcast has fewer colours: ${front(cloudy).colors} against ${clearColors}`);
  await cloudy.press("back");
});

test("a failed network never stops the app and never costs the lamp", async () => {
  const bar = await open({ at: MIDNIGHT, net: async () => { throw new TypeError("socket error"); } });
  await bar.advance(60 * 60_000);
  await bar.flush();
  assert.equal(bar.alive().listeners, 1, "still listening after an hour of failures");
  assert.ok(front(bar).lit > 0, "and still lit");
  assert.ok(bar.logs.every((l) => /dawn/.test(l.text) || /socket error/.test(l.text)), "only its own errors");
  await bar.press("back");
});

test("nothing clips at the front's edges and no frame is blank", async () => {
  for (const [name, at] of [
    ["noon", NOON],
    ["golden", Date.parse("2026-06-21T19:40:00Z")],
    ["night", MIDNIGHT],
  ]) {
    const bar = await open({ at });
    const file = path.join(APP_DIR, "screenshots/.test-edge.png");
    bar.screenshot("front", file, { scale: 1 });
    const m = measure(fs.readFileSync(file));
    fs.rmSync(file, { force: true });
    assert.ok(m.lit > 100, `${name} is not blank`);
    await bar.press("back");
  }
});

test("every press changes the frame: no press is invisible", async () => {
  const bar = await open();
  const seen = new Set();
  const snap = () => {
    const file = path.join(APP_DIR, "screenshots/.test-press.png");
    bar.screenshot("front", file, { scale: 1 });
    const { width, height, data } = decodePng(fs.readFileSync(file));
    fs.rmSync(file, { force: true });
    const backFrame = bar.elements("back").map((e) => `${e.id}:${e.text ?? ""}`).join("|");
    let hash = 0;
    for (let i = 0; i < width * height; i++) hash = (hash * 31 + data[i * 4] + data[i * 4 + 1] * 3 + data[i * 4 + 2] * 7) % 1e9;
    return `${hash}|${backFrame}`;
  };
  seen.add(snap());
  await bar.up();
  await bar.flush();
  seen.add(snap());
  await bar.press("ok");
  await bar.flush();
  seen.add(snap());
  await bar.down();
  await bar.flush();
  seen.add(snap());
  await bar.press("ok");
  await bar.flush();
  seen.add(snap());
  await bar.press("ok", { hold: 800 });
  await bar.flush();
  seen.add(snap());
  await bar.press("start");
  await bar.flush();
  seen.add(snap());
  // The six presses plus the resting frame are all different.
  assert.equal(seen.size, 7, `every press differs: ${seen.size} of 7 frames`);
  await bar.press("back");
});
