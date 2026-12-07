// The NOAA sun equations against published sunrise and sunset times: three cities on three dates (plus three more
// pairs and a polar day), each within 2 minutes, which is the accuracy an alarm clock needs.
//
// Reference times are api.sunrise-sunset.org's, which is the NOAA algorithm at the same -0.833 degree horizon; the
// values were written down on 2026-12-08. Sunrise and sunset are stored as UTC instants here, so the local date of
// each pair is the place's own.
import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./helpers.mjs";

const { sunDay, solarNoon, elevationAt, moonPhase, moonLit, moonName, localMidnight } = loadModule("sun.ts");

const MIN = 60_000;

/** Each pair: where, which local date, and the two instants the reference gives. */
const CASES = [
  {
    place: "London",
    lat: 51.5074,
    lon: -0.1278,
    date: "2026-06-21",
    rise: Date.parse("2026-06-21T03:43:04Z"),
    set: Date.parse("2026-06-21T20:21:36Z"),
    noon: Date.parse("2026-06-21T12:02:20Z"),
  },
  {
    place: "New York",
    lat: 40.7128,
    lon: -74.006,
    date: "2026-03-20",
    rise: Date.parse("2026-03-20T10:58:47Z"),
    set: Date.parse("2026-03-20T23:08:02Z"),
    noon: Date.parse("2026-03-20T17:03:25Z"),
  },
  {
    place: "Sydney",
    lat: -33.8688,
    lon: 151.2093,
    date: "2026-12-08",
    rise: Date.parse("2026-12-07T18:36:59Z"),
    set: Date.parse("2026-12-08T08:56:44Z"),
    noon: Date.parse("2026-12-08T01:46:51Z"),
  },
  {
    place: "Singapore",
    lat: 1.3521,
    lon: 103.8198,
    date: "2026-09-23",
    rise: Date.parse("2026-09-22T22:53:47Z"),
    set: Date.parse("2026-09-23T11:00:34Z"),
    noon: Date.parse("2026-09-23T04:57:10Z"),
  },
  {
    place: "Reykjavik",
    lat: 64.1466,
    lon: -21.9426,
    date: "2026-12-21",
    rise: Date.parse("2026-12-21T11:21:55Z"),
    set: Date.parse("2026-12-21T15:29:48Z"),
    noon: Date.parse("2026-12-21T13:25:51Z"),
  },
];

const minutes = (a, b) => Math.abs(a - b) / MIN;

for (const c of CASES) {
  test(`${c.place} on ${c.date}: sunrise and sunset within 2 minutes of the reference`, () => {
    // The local day: the sunrise is the -0.833 crossing before local solar noon.
    const anchor = Date.parse(`${c.date}T12:00:00Z`);
    const day = sunDay(anchor, c.lat, c.lon, 0);
    assert.ok(day.rise !== null, "a sunrise that day");
    assert.ok(day.set !== null, "a sunset that day");
    assert.ok(minutes(day.rise, c.rise) < 2, `sunrise ${new Date(day.rise).toISOString()} vs ${new Date(c.rise).toISOString()}`);
    assert.ok(minutes(day.set, c.set) < 2, `sunset ${new Date(day.set).toISOString()} vs ${new Date(c.set).toISOString()}`);
    assert.ok(minutes(day.noon, c.noon) < 2, `noon ${new Date(day.noon).toISOString()} vs ${new Date(c.noon).toISOString()}`);
  });
}

test("every reference pair is inside 2 minutes, and the table covers three cities on three dates", () => {
  assert.ok(CASES.length >= 5, "three cities on three dates, plus two more");
  let worst = 0;
  for (const c of CASES) {
    const day = sunDay(Date.parse(`${c.date}T12:00:00Z`), c.lat, c.lon, 0);
    worst = Math.max(worst, minutes(day.rise, c.rise), minutes(day.set, c.set), minutes(day.noon, c.noon));
  }
  assert.ok(worst < 2, `worst is ${worst.toFixed(2)} minutes`);
});

test("the sun is highest at solar noon and the elevation at sunrise is the horizon", () => {
  const c = CASES[0];
  const day = sunDay(Date.parse(`${c.date}T12:00:00Z`), c.lat, c.lon, 0);
  assert.ok(Math.abs(elevationAt(day.noon, c.lat, c.lon) - day.noonElevation) < 0.001);
  for (const t of [day.rise, day.set]) {
    assert.ok(Math.abs(elevationAt(t, c.lat, c.lon) + 0.833) < 0.05, "the crossing sits on the horizon");
  }
  // And nothing in the day is higher than noon.
  for (let q = 0; q < 96; q++) {
    const t = localMidnight(day.noon, 0) + q * 15 * MIN;
    assert.ok(elevationAt(t, c.lat, c.lon) <= day.noonElevation + 0.05);
  }
});

test("a polar day has no sunrise and no sunset, and the moon's phase follows the synodic month", () => {
  // Tromso in midsummer: the sun never sets, and the reference table says so by having no times at all.
  const day = sunDay(Date.parse("2026-06-21T12:00:00Z"), 69.6492, 18.9553, 0);
  assert.equal(day.rise, null);
  assert.equal(day.set, null);
  assert.ok(day.noonElevation > 40, "the midnight sun is high at noon");

  // A known new moon, 2000-01-06 18:14 UTC, is phase 0; one synodic month later is 0 again.
  const newMoon = Date.parse("2000-01-06T18:14:00Z");
  assert.ok(moonPhase(newMoon) < 0.01, String(moonPhase(newMoon)));
  assert.ok(moonPhase(newMoon + 29.530588853 * 86_400_000) > 0.99, "a synodic month wraps back to new");
  assert.ok(Math.abs(moonPhase(newMoon + 14.765 * 86_400_000) - 0.5) < 0.01, "a fortnight later is full");
  assert.ok(moonLit(0.5) > 0.99);
  assert.ok(moonLit(0) < 0.01);
  assert.equal(moonName(0.5), "FULL MOON");
  assert.equal(moonName(0), "NEW MOON");
  assert.equal(moonName(0.25), "FIRST QUARTER");
});

test("solar noon is an absolute instant: it does not depend on the time zone the app is set to", () => {
  const c = CASES[0];
  const anchor = Date.parse(`${c.date}T12:00:00Z`);
  const utc = solarNoon(anchor, c.lat, c.lon, 0);
  const plusOneHour = solarNoon(anchor, c.lat, c.lon, 60);
  // The sun is highest at one instant on Earth; the place's offset only decides which local day that is. Both calls
  // land on the same instant, and both are on the local day each offset names.
  assert.ok(Math.abs(plusOneHour - utc) < 60_000, `${plusOneHour} vs ${utc}`);
  assert.ok(localMidnight(utc, 60) <= plusOneHour && plusOneHour < localMidnight(utc, 60) + 86_400_000);
});
