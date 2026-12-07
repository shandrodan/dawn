/**
 * Where the sun is, and when it does things. Pure math, no device calls.
 *
 * The position uses the NOAA solar calculator equations (https://gml.noaa.gov/grad/solcalc/calcdetails.html): mean
 * longitude and anomaly, equation of centre, apparent longitude, obliquity, declination, equation of time, hour angle.
 * Times are checked against US Naval Observatory tables in test/sun.test.mjs.
 *
 * Elevations are geometric (the centre of the disc, no refraction). Sunrise and sunset are the usual -0.833 degrees:
 * refraction plus the sun's radius.
 */

export const MIN = 60_000;
export const DAY = 86_400_000;
export const HORIZON = -0.833;
/** The sun is in its golden hour below this and above the horizon. */
export const GOLDEN = 10;

const RAD = Math.PI / 180;
const sin = (d: number) => Math.sin(d * RAD);
const cos = (d: number) => Math.cos(d * RAD);

export interface SunPosition {
  /** Degrees above the horizon. */
  elevation: number;
  /** Degrees; 0 at solar noon, negative in the morning. */
  hourAngle: number;
  /** Degrees north of the celestial equator. */
  declination: number;
}

export function sunPosition(ms: number, lat: number, lon: number): SunPosition {
  const T = (ms / DAY + 2440587.5 - 2451545) / 36525;
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C =
    sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    sin(2 * M) * (0.019993 - 0.000101 * T) +
    sin(3 * M) * 0.000289;
  const omega = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * sin(omega);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * cos(omega);
  const decl = Math.asin(sin(eps) * sin(lambda)) / RAD;
  const y = Math.tan((eps / 2) * RAD) ** 2;
  const eqTime =
    (4 / RAD) *
    (y * sin(2 * L0) -
      2 * e * sin(M) +
      4 * e * y * sin(M) * cos(2 * L0) -
      0.5 * y * y * sin(4 * L0) -
      1.25 * e * e * sin(2 * M));

  const utcMinutes = (((ms % DAY) + DAY) % DAY) / MIN;
  const solarMinutes = (((utcMinutes + eqTime + 4 * lon) % 1440) + 1440) % 1440;
  const hourAngle = solarMinutes / 4 - 180;
  const cosZenith = sin(lat) * sin(decl) + cos(lat) * cos(decl) * cos(hourAngle);
  return {
    elevation: 90 - Math.acos(Math.max(-1, Math.min(1, cosZenith))) / RAD,
    hourAngle,
    declination: decl,
  };
}

export const elevationAt = (ms: number, lat: number, lon: number): number => sunPosition(ms, lat, lon).elevation;

/** The UTC instant of local midnight that starts the local day holding `ms`. */
export function localMidnight(ms: number, offsetMin: number): number {
  return Math.floor((ms + offsetMin * MIN) / DAY) * DAY - offsetMin * MIN;
}

/** Solar noon of the local day holding `ms`. */
export function solarNoon(ms: number, lat: number, lon: number, offsetMin: number): number {
  let t = localMidnight(ms, offsetMin) + DAY / 2;
  for (let i = 0; i < 3; i++) t -= sunPosition(t, lat, lon).hourAngle * 4 * MIN;
  return t;
}

/** When the sun crosses `height` between `from` and `to` (one crossing at most), or null. */
function crossing(from: number, to: number, height: number, lat: number, lon: number): number | null {
  let a = from;
  let b = to;
  const fa = elevationAt(a, lat, lon) - height;
  const fb = elevationAt(b, lat, lon) - height;
  if (fa < 0 === fb < 0) return null;
  while (b - a > 5000) {
    const mid = (a + b) / 2;
    if (elevationAt(mid, lat, lon) - height < 0 === fa < 0) a = mid;
    else b = mid;
  }
  return (a + b) / 2;
}

export interface SunDay {
  noon: number;
  /** Null when the sun does not cross the horizon that day (polar day or night). */
  rise: number | null;
  set: number | null;
  /** Evening golden hour starts: the sun comes down through GOLDEN degrees. Null if it never gets that high. */
  golden: number | null;
  /** Morning golden hour ends. */
  goldenEnd: number | null;
  noonElevation: number;
}

export function sunDay(ms: number, lat: number, lon: number, offsetMin: number): SunDay {
  const noon = solarNoon(ms, lat, lon, offsetMin);
  const half = DAY / 2;
  return {
    noon,
    rise: crossing(noon - half, noon, HORIZON, lat, lon),
    set: crossing(noon, noon + half, HORIZON, lat, lon),
    golden: crossing(noon, noon + half, GOLDEN, lat, lon),
    goldenEnd: crossing(noon - half, noon, GOLDEN, lat, lon),
    noonElevation: elevationAt(noon, lat, lon),
  };
}

// ---------- Moon ----------

/** A known new moon: 2000-01-06 18:14 UTC. */
const NEW_MOON = 947182440000;
const SYNODIC = 29.530588853 * DAY;

/** The moon's age as a share of the synodic month: 0 new, 0.25 first quarter, 0.5 full. A mean phase, good to a day. */
export function moonPhase(ms: number): number {
  const p = ((ms - NEW_MOON) / SYNODIC) % 1;
  return p < 0 ? p + 1 : p;
}

/** Share of the disc that is lit, 0 to 1. */
export const moonLit = (phase: number): number => (1 - Math.cos(2 * Math.PI * phase)) / 2;

export function moonName(phase: number): string {
  const names = [
    "NEW MOON",
    "WAXING CRESCENT",
    "FIRST QUARTER",
    "WAXING GIBBOUS",
    "FULL MOON",
    "WANING GIBBOUS",
    "LAST QUARTER",
    "WANING CRESCENT",
  ];
  return names[Math.floor(phase * 8 + 0.5) % 8];
}
