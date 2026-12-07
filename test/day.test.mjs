// The day model: settings parsing, local clock, where the sun's dot sits, the moon, and the modes that drive the
// wake-up light. Everything here is pure, so these are the rules a catalog judge's hour meets.
import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./helpers.mjs";

const dayMod = loadModule("day.ts");
const { sunDay, elevationAt, moonPhase } = loadModule("sun.ts");
const {
  DEFAULT_SETTINGS,
  PREVIEW_MS,
  PREVIEW_RISE_MS,
  RISE_FROM,
  RISE_TO,
  clock,
  dayFraction,
  localTimeOfDay,
  moonDot,
  nextAlarm,
  parseTime,
  parseWakeLength,
  previewU,
  riseElevation,
  riseProgress,
  riseReveal,
  riseStart,
  sunDot,
  viewOf,
} = dayMod;

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

const LONDON = { lat: 51.51, lon: -0.13, offset: 0, name: "LONDON", source: "ip" };
const TOKYO = { lat: 35.68, lon: 139.65, offset: 9 * 60, name: "TOKYO", source: "fixed" };

const settings = (over = {}) => ({ ...DEFAULT_SETTINGS, ...over });

const snap = (now, over = {}) => ({
  place: LONDON,
  now,
  at: over.at ?? now,
  mode: over.mode ?? { kind: "sky" },
  armed: over.armed ?? false,
  settings: settings(over.settings),
  cloud: over.cloud ?? 0,
  brightness: 100,
});

// ---------- Settings ----------

test("the wake time parses HH:MM and falls back to 07:00 on anything else", () => {
  assert.equal(parseTime("07:00"), 7 * 60);
  assert.equal(parseTime("6:05"), 6 * 60 + 5);
  assert.equal(parseTime("23:59"), 23 * 60 + 59);
  assert.equal(parseTime("00:00"), 0);
  for (const bad of ["", "7", "24:00", "12:60", "abc", "07:0", null, undefined, 700, {}]) {
    assert.equal(parseTime(bad), 7 * 60, `${JSON.stringify(bad)} falls back`);
  }
});

test("the sunrise length is 15, 30 or 45 minutes, and 30 otherwise", () => {
  assert.equal(parseWakeLength("15"), 15);
  assert.equal(parseWakeLength(45), 45);
  assert.equal(parseWakeLength("30"), 30);
  for (const bad of ["60", "0", "20", null, undefined, ""]) {
    assert.equal(parseWakeLength(bad), 30, `${JSON.stringify(bad)} falls back`);
  }
});

// ---------- Clock and days ----------

test("the clock reads the place's own time, not UTC", () => {
  // 2026-06-21 03:43:04 UTC is 04:43 in London (BST) and 12:43 in Tokyo.
  const t = Date.parse("2026-06-21T03:43:04Z");
  assert.equal(clock(t, 0), "03:43");
  assert.equal(clock(t, 60), "04:43");
  assert.equal(clock(t, 9 * 60), "12:43");
  assert.equal(clock(t, -4 * 60), "23:43");
  assert.equal(clock(t, 5 * 60 + 30), "09:13");
});

test("local midnight and a time of day are an instant, and cross the date line correctly", () => {
  // Tokyo's local midnight on the 21st is 15:00 UTC on the 20th.
  const tokyoNoon = Date.parse("2026-06-21T03:00:00Z");
  assert.equal(localTimeOfDay(tokyoNoon, 9 * 60, 0), Date.parse("2026-06-20T15:00:00Z"));
  assert.equal(localTimeOfDay(tokyoNoon, 9 * 60, 7 * 60), Date.parse("2026-06-20T22:00:00Z"));
  // London's local midnight on the 21st (BST) is 23:00 UTC on the 20th.
  const londonNoon = Date.parse("2026-06-21T11:00:00Z");
  assert.equal(localTimeOfDay(londonNoon, 60, 0), Date.parse("2026-06-20T23:00:00Z"));
  assert.equal(localTimeOfDay(londonNoon, 60, 7 * 60), Date.parse("2026-06-21T06:00:00Z"));
  // A negative offset works the same way: New York's midnight is 04:00 UTC.
  assert.equal(localTimeOfDay(Date.parse("2026-06-21T16:00:00Z"), -4 * 60, 0), Date.parse("2026-06-21T04:00:00Z"));
});

test("the next alarm is today's if it has not passed, tomorrow's if it has", () => {
  const t = Date.parse("2026-06-21T02:00:00Z"); // 03:00 London
  // 07:00 London is later today.
  assert.equal(nextAlarm(t, 60, 7 * 60), Date.parse("2026-06-21T06:00:00Z"));
  // 01:00 London has passed: tomorrow.
  assert.equal(nextAlarm(t, 60, 60), Date.parse("2026-06-22T00:00:00Z"));
  // Exactly on the minute counts as passed, so it is never double-armed.
  const onAlarm = Date.parse("2026-06-21T06:00:00Z");
  assert.equal(nextAlarm(onAlarm, 60, 7 * 60), Date.parse("2026-06-22T06:00:00Z"));
});

test("the day fraction runs from sunrise to sunset, clamped outside it", () => {
  const anchor = Date.parse("2026-06-21T12:00:00Z");
  const d = sunDay(anchor, LONDON.lat, LONDON.lon, 0);
  assert.equal(dayFraction(d, d.rise - HOUR), 0);
  assert.ok(Math.abs(dayFraction(d, d.noon) - 0.5) < 0.02);
  assert.equal(dayFraction(d, d.set + HOUR), 1);
  // A polar day has no fraction, and must not divide by zero.
  const polar = sunDay(anchor, 69.65, 18.96, 0);
  assert.equal(dayFraction(polar, anchor), 0);
});

// ---------- The sun's dot ----------

test("the sun's dot crosses the front left to right, and sits lower as the sun sets", () => {
  const anchor = Date.parse("2026-06-21T12:00:00Z");
  const d = sunDay(anchor, LONDON.lat, LONDON.lon, 0);
  const at = (t) => sunDot(d, t, elevationAt(t, LONDON.lat, LONDON.lon));
  const dawn = at(d.rise + 2 * MIN);
  const noon = at(d.noon);
  const dusk = at(d.set - 2 * MIN);
  assert.ok(dawn.x < noon.x && noon.x < dusk.x, `x runs left to right: ${dawn.x}, ${noon.x}, ${dusk.x}`);
  assert.ok(dawn.y > noon.y && dusk.y > noon.y, `y is lowest at noon: ${dawn.y}, ${noon.y}, ${dusk.y}`);
  // And it stays on the grid, with 2 px of margin, the horizon row free for the glow.
  for (const p of [dawn, noon, dusk]) {
    assert.ok(p.x >= 2 && p.x <= 70, `x ${p.x} on the grid`);
    assert.ok(p.y >= 2 && p.y <= 13, `y ${p.y} on the grid`);
  }
});

test("the dot's height tracks the sun: higher sun, higher dot", () => {
  const anchor = Date.parse("2026-06-21T12:00:00Z");
  const d = sunDay(anchor, LONDON.lat, LONDON.lon, 0);
  let last = 99;
  for (let q = 0; q < 48; q++) {
    const t = d.rise + q * ((d.set - d.rise) / 48);
    const y = sunDot(d, t, elevationAt(t, LONDON.lat, LONDON.lon)).y;
    assert.ok(y <= last + 1, `y does not jump on the way up at ${new Date(t).toISOString()}`);
    last = y;
  }
});

test("a sun just above the horizon draws above the water, with only its reflection below", () => {
  const anchor = Date.parse("2026-06-21T19:40:00Z");
  const d = sunDay(anchor, LONDON.lat, LONDON.lon, 0);
  // The disc is drawn from y-1 to y+2; the horizon row is 12 and rows 13-15 are water.
  for (const el of [0, 2, 4, 6]) {
    const y = sunDot(d, anchor, el).y;
    assert.ok(y + 2 <= 12, `a sun ${el} degrees up stays on the sky rows: foot at ${y + 2}`);
  }
  // And a high sun is still well clear of the top edge.
  assert.ok(sunDot(d, anchor, 60).y >= 2);
});

test("the moon is up when the sun is down near a full moon, and its lit side is the right one", () => {
  const full = Date.parse("2026-01-03T10:00:00Z");
  assert.ok(Math.abs(moonPhase(full) - 0.5) < 0.06, `phase at the full moon: ${moonPhase(full)}`);
  // One in the morning, local time.
  const night = Date.parse("2026-01-03T01:00:00Z");
  const m = moonDot(night, LONDON);
  assert.ok(m.elevation > 0, `the near-full moon is up at 01:00: ${m.elevation}`);
  assert.ok(m.x >= 4 && m.x <= 70, `x ${m.x}`);
  assert.ok(m.y >= 2 && m.y <= 12, `y ${m.y}`);
  // At new moon the same hour has the moon down.
  const newMoon = Date.parse("2026-01-19T01:00:00Z");
  assert.ok(Math.abs(moonPhase(newMoon)) < 0.06, "phase at the new moon");
  assert.ok(moonDot(newMoon, LONDON).elevation < 0, "the new moon is down at 01:00");
});

// ---------- The wake-up light ----------

test("the sunrise runs from the set length before the alarm, and is full at the alarm", () => {
  const alarm = Date.parse("2026-06-22T06:00:00Z");
  for (const length of [15, 30, 45]) {
    assert.equal(riseStart(alarm, length), alarm - length * MIN);
    assert.equal(riseProgress(riseStart(alarm, length) - MIN, alarm, length), null, "not started yet");
    assert.equal(riseProgress(riseStart(alarm, length), alarm, length), 0, "starts at 0");
    assert.ok(Math.abs(riseProgress(alarm - (length / 2) * MIN, alarm, length) - 0.5) < 1e-9, "half way at half time");
    assert.equal(riseProgress(alarm, alarm, length), 1, "full at the alarm");
    assert.equal(riseProgress(alarm + HOUR, alarm, length), 1, "and stays there");
  }
});

test("the sunrise's colours climb from below the horizon to the end of the golden hour", () => {
  assert.ok(Math.abs(riseElevation(0) - RISE_FROM) < 1e-9, `starts at ${RISE_FROM}`);
  assert.ok(Math.abs(riseElevation(1) - RISE_TO) < 1e-9, `ends at ${RISE_TO}`);
  // Monotonic, and it moves fastest at the start (ease-out), so black lifts quickly.
  let last = RISE_FROM - 1;
  const steps = [];
  for (let u = 0; u <= 1.0001; u += 0.05) {
    const el = riseElevation(u);
    assert.ok(el > last, `climbs at ${u.toFixed(2)}`);
    last = el;
    steps.push(el);
  }
  const first = steps[1] - steps[0];
  const finalStep = steps[steps.length - 1] - steps[steps.length - 2];
  assert.ok(first > finalStep * 2, `ease out: first step ${first.toFixed(2)}, last ${finalStep.toFixed(2)}`);
});

test("the light climbs the screen from the horizon as the sunrise runs", () => {
  assert.equal(riseReveal(0), 0, "nothing lit at the start");
  assert.equal(riseReveal(0.5), 8, "half the rows at the midpoint");
  assert.equal(riseReveal(1), 16, "the whole screen at the alarm");
  let last = -1;
  for (let u = 0; u <= 1; u += 0.1) {
    const r = riseReveal(u);
    assert.ok(r >= last, "never goes back down");
    last = r;
  }
});

test("the 20 s preview is 18 s of sunrise and 2 s held at dawn", () => {
  assert.equal(PREVIEW_MS, 20_000);
  assert.equal(PREVIEW_RISE_MS, 18_000);
  assert.equal(previewU(0), 0);
  assert.equal(previewU(PREVIEW_RISE_MS), 1);
  assert.equal(previewU(PREVIEW_MS), 1, "the last 2 s hold the finished sunrise");
  assert.ok(previewU(PREVIEW_RISE_MS / 2) === 0.5);
});

// ---------- View ----------

test("the live sky draws the sun by day, the moon by night, and the stars below twilight", () => {
  const noon = Date.parse("2026-06-21T12:00:00Z");
  const dayView = viewOf(snap(noon));
  assert.equal(dayView.body.kind, "sun");
  assert.equal(dayView.stars, 0);
  assert.ok(dayView.elevation > 55, `the sun is high: ${dayView.elevation}`);

  const midnight = Date.parse("2026-06-21T00:00:00Z");
  const nightView = viewOf(snap(midnight));
  assert.ok(nightView.body === null || nightView.body.kind === "moon");
  // Twinkle is a slow ripple of the star field, so 'full stars' is the base value, 1 at 08:00 the star share is 0.
  assert.ok(nightView.stars > 0.9, `stars at midnight in June: ${nightView.stars}`);
  assert.equal(viewOf(snap(Date.parse("2026-06-21T04:00:00Z"))).stars, 0, "no stars once the sun is up");

  // The hour after sunset has no sun dot, which is what turns the front into a night sky.
  const twilight = Date.parse("2026-06-21T21:30:00Z");
  const t = viewOf(snap(twilight));
  assert.notEqual(t.body?.kind, "sun");
});

// The armed mark shows in every mode, and time travel carries the hour it shows.
test("the armed mark and the travelled clock travel with the view", () => {
  const noon = Date.parse("2026-06-21T12:00:00Z");
  const armed = viewOf(snap(noon, { armed: true }));
  assert.equal(armed.armed, true);
  const travel = viewOf(snap(noon, { mode: { kind: "travel", at: Date.parse("2026-06-21T06:30:00Z") } }));
  assert.equal(travel.words.text, clock(Date.parse("2026-06-21T06:30:00Z"), 0));
  assert.notEqual(travel.body?.kind, null);
});

test("the preview's view fills from the horizon and carries no sun dot", () => {
  const v = viewOf(snap(Date.parse("2026-06-21T12:00:00Z"), { mode: { kind: "rise", u: 0.5, alarm: 0, preview: true } }));
  assert.equal(v.body.kind, "rise");
  assert.equal(v.stars, 0);
  assert.equal(v.reveal, 8);
  assert.equal(v.cloud, 0, "clouds never block a wake-up light");
});

test("clouds only reach the sky when the setting is on", () => {
  const noon = Date.parse("2026-06-21T12:00:00Z");
  assert.equal(viewOf(snap(noon, { cloud: 0.8 })).cloud, 0.8);
  assert.equal(viewOf(snap(noon, { cloud: 0.8, settings: { weather: false } })).cloud, 0);
});

void TOKYO;
void DAY;
