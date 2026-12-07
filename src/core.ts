/**
 * The core logic, pure: where the sun is, and what colour the sky is because of it. No device calls, no clock, no
 * fetch, so a test can pin an instant and a place and read the answer.
 *
 * The position uses the NOAA solar calculator equations: mean longitude and anomaly, equation of centre, apparent
 * longitude, obliquity, declination, equation of time, hour angle.
 *
 * The sky is authored as key points on the sun's height and mixed in OKLab, never in RGB: an RGB mix of blue into
 * amber goes muddy grey-brown, which is exactly the look a sunset must not have.
 */

export const MIN = 60_000;
export const DAY = 86_400_000;
/** The horizon the sunrise and sunset times use: refraction plus half the sun's disc. */
export const HORIZON = -0.833;
/** The sun's height the golden hour ends at, degrees. */
export const GOLDEN = 10;

const RAD = Math.PI / 180;
const sin = (d: number) => Math.sin(d * RAD);
const cos = (d: number) => Math.cos(d * RAD);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

// ---------- Sun position ----------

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
    elevation: 90 - Math.acos(clamp(cosZenith, -1, 1)) / RAD,
    hourAngle,
    declination: decl,
  };
}

export const elevationAt = (ms: number, lat: number, lon: number): number => sunPosition(ms, lat, lon).elevation;

/** The UTC instant of local midnight that starts the local day holding `ms`. */
export function localMidnight(ms: number, offsetMin: number): number {
  return Math.floor((ms + offsetMin * MIN) / DAY) * DAY - offsetMin * MIN;
}

/** Solar noon of the local day holding `ms`, by iteration on the hour angle. */
export function solarNoon(ms: number, lat: number, lon: number, offsetMin: number): number {
  let t = localMidnight(ms, offsetMin) + DAY / 2;
  for (let i = 0; i < 3; i++) t -= sunPosition(t, lat, lon).hourAngle * 4 * MIN;
  return t;
}

/** When the sun crosses `height` between `from` and `to` (at most one crossing), or null. */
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
  /** The evening golden hour starts: the sun comes down through GOLDEN degrees. */
  golden: number | null;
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
    noonElevation: elevationAt(noon, lat, lon),
  };
}

// ---------- OKLab colour ----------

export type Lab = readonly [number, number, number];
/** 0xRRGGBB. */
export type Rgb = number;

const toLinear = (c: number): number => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const toSrgb = (v: number): number => {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return clamp(Math.round(c * 255), 0, 255);
};

export function labOf(rgb: Rgb): Lab {
  const r = toLinear((rgb >> 16) & 255);
  const g = toLinear((rgb >> 8) & 255);
  const b = toLinear(rgb & 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export const lab = (hex: string): Lab => labOf(parseInt(hex.slice(1, 7), 16));

export function rgbFromLab(c: Lab): Rgb {
  const l = (c[0] + 0.3963377774 * c[1] + 0.2158037573 * c[2]) ** 3;
  const m = (c[0] - 0.1055613458 * c[1] - 0.0638541728 * c[2]) ** 3;
  const s = (c[0] - 0.0894841775 * c[1] - 1.291485548 * c[2]) ** 3;
  return (
    (toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) << 16) |
    (toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) << 8) |
    toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.70762701 * s)
  );
}

export const mix = (a: Lab, b: Lab, t: number): Lab => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

// ---------- Sky ----------

/** The sky at one sun height: the zenith, a middle stop, and the horizon. */
export interface SkyKey {
  el: number;
  top: string;
  mid: string;
  horizon: string;
}

/**
 * Authored as LED colours: deeper and more saturated than a screen sky, because the panel washes pastels out. The
 * table is PROJECT.md's, one row per named part of the day, with the middle stop added so blue into amber never passes
 * through grey.
 */
export const SKY: readonly SkyKey[] = [
  { el: -18, top: "#02020C", mid: "#030414", horizon: "#070A20" },
  { el: -12, top: "#04041A", mid: "#070A2A", horizon: "#101A48" },
  { el: -9, top: "#0A0836", mid: "#141458", horizon: "#27388C" },
  { el: -5, top: "#18105C", mid: "#52207A", horizon: "#D8456E" },
  { el: -2, top: "#2E1C74", mid: "#8C2C80", horizon: "#FF4A1C" },
  { el: 0, top: "#33348C", mid: "#A8487A", horizon: "#FF6A14" },
  { el: 5, top: "#2456B4", mid: "#9C80B4", horizon: "#FFA826" },
  { el: 18, top: "#1458D0", mid: "#5C98E4", horizon: "#FFE2B0" },
  { el: 30, top: "#0C50D4", mid: "#3C8CEC", horizon: "#A8DCFF" },
  { el: 50, top: "#0646D0", mid: "#2A80F0", horizon: "#8CD2FF" },
];

const LABS = SKY.map((k) => [lab(k.top), lab(k.mid), lab(k.horizon)] as const);

/** The three stops at a sun height, mixed in OKLab between the two keys either side. */
export function skyStops(el: number): [Lab, Lab, Lab] {
  let i = 0;
  while (i < SKY.length - 2 && el > SKY[i + 1].el) i++;
  const t = clamp((el - SKY[i].el) / (SKY[i + 1].el - SKY[i].el), 0, 1);
  return [mix(LABS[i][0], LABS[i + 1][0], t), mix(LABS[i][1], LABS[i + 1][1], t), mix(LABS[i][2], LABS[i + 1][2], t)];
}

/** Share of the height, from the top, where the middle stop sits. */
const MID_AT = 0.56;

/** One colour per row of a 16-row front, top to bottom. Row 15 is the horizon. */
export function skyRows(el: number): Lab[] {
  const [top, middle, horizon] = skyStops(el);
  const rows: Lab[] = [];
  for (let y = 0; y < 16; y++) {
    const t = y / 15;
    rows.push(
      t < MID_AT
        ? mix(top, middle, t / MID_AT)
        : mix(middle, horizon, Math.pow((t - MID_AT) / (1 - MID_AT), 1.15)),
    );
  }
  return rows;
}

// ---------- LED output ----------

/** Gamma on the way to the LEDs. Mild: it deepens the pastels without turning dusk black. Tune on a device. */
export const LED_GAMMA = 1.2;
/** The brightest channel of a lit pixel is never below this, so a dim sky holds steady instead of flickering. */
export const MIN_LEVEL = 10;
/** A channel dimmer than this is switched off, out of the panel's noise floor. */
export const MIN_CHANNEL = 3;

const gammaTable: number[] = [];

/** The sRGB colour the panel is given: gamma, the minimum level, and the noise floor. */
export function led(rgb: Rgb): Rgb {
  if (rgb === 0) return 0;
  const one = (v: number): number => {
    let out = gammaTable[v];
    if (out === undefined) out = gammaTable[v] = Math.round(255 * Math.pow(v / 255, LED_GAMMA));
    return out;
  };
  let r = one((rgb >> 16) & 255);
  let g = one((rgb >> 8) & 255);
  let b = one(rgb & 255);
  const top = Math.max(r, g, b);
  if (top < MIN_LEVEL) {
    const k = MIN_LEVEL / top;
    r = Math.round(r * k);
    g = Math.round(g * k);
    b = Math.round(b * k);
  }
  if (r < MIN_CHANNEL) r = 0;
  if (g < MIN_CHANNEL) g = 0;
  if (b < MIN_CHANNEL) b = 0;
  return (r << 16) | (g << 8) | b;
}

/** The 16 rows of the front at one sun height, as the panel finally gets them. */
export function skyPixels(el: number): Rgb[] {
  return skyRows(el).map((c) => led(rgbFromLab(c)));
}
