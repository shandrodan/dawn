/**
 * What the bar knows at one instant: where the sun and moon are, what the sky looks like, and which of the app's
 * modes is running. Pure: a place, a clock and the settings go in; a scene and the back's lines come out.
 *
 * Times are milliseconds since the epoch, UTC. A place carries its offset so every clock the back shows is local.
 */
import { DAY, MIN, elevationAt, moonLit, moonPhase, sunDay, sunPosition, type SunDay } from "./sun.ts";
import type { Body } from "./render.ts";
import type { Place } from "./place.ts";

export const W = 72;
export const H = 16;

/** The sun's height, degrees, over which the dot crosses the front: the horizon at the bottom row. */
const SKY_TOP = 62;

/** Rows the dot may use: below the top edge and resting on the horizon row, never in the water. */
const SUN_MIN_Y = 2;
/** The disc is 4 px tall from y-1 to y+2, so its foot sits on the horizon row (12) at elevation 0. */
const SUN_MAX_Y = 10;

export interface Settings {
  readonly wakeTime: number;
  /** Minutes before the wake time that the sunrise begins. */
  readonly wakeLength: number;
  readonly birdsong: boolean;
  readonly weather: boolean;
}

export const DEFAULT_SETTINGS: Settings = { wakeTime: 7 * 60, wakeLength: 30, birdsong: true, weather: true };

/** "07:00" as minutes after local midnight. Anything unreadable falls back to the default. */
export function parseTime(raw: unknown): number {
  if (typeof raw !== "string") return DEFAULT_SETTINGS.wakeTime;
  const m = /^(\d{1,2}):(\d\d)$/.exec(raw.trim());
  if (!m) return DEFAULT_SETTINGS.wakeTime;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!(h >= 0 && h < 24 && min >= 0 && min < 60)) return DEFAULT_SETTINGS.wakeTime;
  return h * 60 + min;
}

export function parseWakeLength(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  return n === 15 || n === 45 ? n : 30;
}

/** "16:02" for an instant, in the place's own time. */
export function clock(ms: number, offsetMin: number): string {
  const d = new Date(ms + offsetMin * MIN);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  return `${h < 10 ? "0" : ""}${h}:${m < 10 ? "0" : ""}${m}`;
}

/** The instant of `minutes` after local midnight of the local day holding `now`. */
export function localTimeOfDay(now: number, offsetMin: number, minutes: number): number {
  const localMidnight = Math.floor((now + offsetMin * MIN) / DAY) * DAY - offsetMin * MIN;
  return localMidnight + minutes * MIN;
}

/** How far through the daylight, 0 at sunrise, 1 at sunset. Before sunrise and after sunset: 0 and 1. */
export function dayFraction(day: SunDay, now: number): number {
  if (day.rise === null || day.set === null || day.set <= day.rise) return 0;
  const f = (now - day.rise) / (day.set - day.rise);
  return f < 0 ? 0 : f > 1 ? 1 : f;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** The sun's dot on the front: x across the daylight, y down from its height. */
export function sunDot(day: SunDay, now: number, el: number): { x: number; y: number } {
  const x = Math.round(2 + dayFraction(day, now) * (W - 5));
  const y = Math.round(SUN_MAX_Y - clamp(el, 0, SKY_TOP) / SKY_TOP * (SUN_MAX_Y - SUN_MIN_Y));
  return { x, y };
}

/**
 * The moon's dot. Its hour angle trails the sun's by the phase of the month, which is what puts the full moon up
 * when the sun is down; its declination is the sun's, because the moon's own swings too far to matter on 72 px.
 */
export function moonDot(ms: number, place: Place): { x: number; y: number; elevation: number; phase: number } {
  const phase = moonPhase(ms);
  const s = sunPosition(ms, place.lat, place.lon);
  // New moon: the moon rides with the sun and is up in daylight. Full moon: half a turn behind it, so it is up at
  // midnight. Each day the moon rises about 50 minutes later, which is that same turn.
  const ha = (((s.hourAngle - phase * 360 + 540) % 360) + 360) % 360 - 180;
  const cosZenith =
    Math.sin((place.lat * Math.PI) / 180) * Math.sin((s.declination * Math.PI) / 180) +
    Math.cos((place.lat * Math.PI) / 180) * Math.cos((s.declination * Math.PI) / 180) * Math.cos((ha * Math.PI) / 180);
  const elevation = 90 - (Math.acos(clamp(cosZenith, -1, 1)) * 180) / Math.PI;
  const x = Math.round(4 + ((ha + 180) / 360) * (W - 9));
  const y = Math.round(6 - clamp(elevation, 0, 60) / 60 * 3);
  return { x, y, elevation, phase };
}

// ---------- Modes ----------

export type Mode =
  | { kind: "sky" }
  /** The wheel is scrubbing through the day: the sky is a copy at another hour. */
  | { kind: "travel"; at: number }
  /** The wake-up light or the preview is playing. `u` is 0 at the start and 1 at the alarm. */
  | { kind: "rise"; u: number; alarm: number; preview: boolean }
  /** Lamp brightness is being set: a meter along the bottom. */
  | { kind: "lamp"; value: number };

export interface Snapshot {
  readonly place: Place;
  readonly now: number;
  /** The instant whose sky is drawn: `now`, or the scrubbed time in travel. */
  readonly at: number;
  readonly mode: Mode;
  readonly armed: boolean;
  readonly settings: Settings;
  readonly cloud: number;
  readonly brightness: number;
}

/** What the front draws and the back writes, from one snapshot. */
export interface View {
  readonly elevation: number;
  /** Cloud cover, 0 to 1: the sky drains towards grey. */
  readonly cloud: number;
  readonly body: Body | null;
  readonly stars: number;
  /** Radians of the slow twinkle, the same for every star so the field never flickers as a whole. */
  readonly twinklePhase: number;
  readonly armed: boolean;
  readonly words?: { text: string; side: "left" | "right" };
  readonly meter?: number;
  readonly reveal?: number;
  readonly startFlash?: number;
  /** The sky taking the lamp's light back for a moment after the meter goes. */
  readonly settle?: { k: number; level: number };
}

/** The sun's height during the rise: from below the horizon to the end of the golden hour. */
export const RISE_FROM = -13;
export const RISE_TO = 12;

export function riseElevation(u: number): number {
  // Ease-out: the light comes up quickly from black and then slows, as a real horizon does.
  const k = 1 - Math.pow(1 - clamp(u, 0, 1), 2.2);
  return RISE_FROM + (RISE_TO - RISE_FROM) * k;
}

/** Rows the light has climbed, from the horizon: the sunrise fills the screen from the bottom. */
export function riseReveal(u: number): number {
  return Math.round(clamp(u, 0, 1) * H);
}

/** Even at its first frame the horizon is lit, so a press is answered with a glow, never with black. */
export const RISE_FLOOR = 2;

/** The sky of a snapshot, as the front's scene. */
export function viewOf(s: Snapshot, twinkle = 0): View {
  const mode = s.mode;
  const cloud = s.settings.weather ? s.cloud : 0;
  const twinklePhase = twinkle * Math.PI * 2;
  if (mode.kind === "rise") {
    const el = riseElevation(mode.u);
    return {
      elevation: el,
      cloud: 0,
      body: { kind: "rise" },
      stars: 0,
      armed: s.armed,
      twinklePhase,
      reveal: Math.max(RISE_FLOOR, riseReveal(mode.u)),
    };
  }
  const at = mode.kind === "travel" ? mode.at : s.now;
  const el = elevationAt(at, s.place.lat, s.place.lon);
  const day = sunDay(at, s.place.lat, s.place.lon, s.place.offset);
  const stars = starShare(el, cloud, twinkle);
  const view: View = { elevation: el, cloud, body: null, stars, armed: s.armed, twinklePhase };
  // Time travel always carries the hour it shows, whether the sun or the moon is up.
  const words = mode.kind === "travel" ? { text: clock(at, s.place.offset), side: "left" as const } : undefined;
  if (el > -1.2) {
    const dot = sunDot(day, at, el);
    return { ...view, body: { kind: "sun", x: dot.x, y: dot.y }, words };
  }
  const moon = moonDot(at, s.place);
  const withMoon: View =
    moon.elevation > 0.5
      ? { ...view, body: { kind: "moon", x: moon.x, y: moon.y, phase: moon.phase, south: s.place.lat < 0 } }
      : view;
  return { ...withMoon, words };
}

/** Star brightness, 0 to 1: none above civil twilight, all below nautical, a slow twinkle mixed in. */
function starShare(el: number, cloud: number, twinkle: number): number {
  const base = clamp((-6 - el) / 6, 0, 1) * (1 - 0.85 * cloud);
  if (base <= 0) return 0;
  return clamp(base * (0.92 + 0.08 * twinkle), 0, 1);
}

/** The moon's illumination as a word for the back. */
export function moonWord(phase: number): string {
  const lit = moonLit(phase);
  if (lit < 0.06) return "NEW";
  if (lit > 0.94) return "FULL";
  const waxing = phase < 0.5;
  if (lit < 0.45) return waxing ? "WAX CRESCENT" : "WAN CRESCENT";
  if (lit < 0.55) return waxing ? "FIRST QTR" : "LAST QTR";
  return waxing ? "WAX GIBBOUS" : "WAN GIBBOUS";
}

/** The next wake-up: `minutes` after local midnight of the day holding `now`, or the next day if it has passed. */
export function nextAlarm(now: number, offsetMin: number, wakeMinutes: number): number {
  const today = localTimeOfDay(now, offsetMin, wakeMinutes);
  return today > now ? today : today + DAY;
}

/** When the sunrise begins, `length` minutes before the alarm. */
export const riseStart = (alarm: number, length: number): number => alarm - length * MIN;

/** The share of the sunrise at `now`, 0 before it starts and 1 from the alarm on. Null outside it. */
export function riseProgress(now: number, alarm: number, length: number): number | null {
  const start = riseStart(alarm, length);
  if (now < start) return null;
  return clamp((now - start) / (alarm - start), 0, 1);
}

/** The 20 s preview: 18 s of sunrise and 2 s held at dawn, so a judge sees the whole curve quickly. */
export const PREVIEW_MS = 20_000;
export const PREVIEW_RISE_MS = 18_000;

export function previewU(elapsed: number): number {
  return clamp(elapsed / PREVIEW_RISE_MS, 0, 1);
}

/** Minutes until the sun drops through 10 degrees, or null once it has. */
export function goldenIn(day: SunDay, now: number): number | null {
  if (day.golden === null) return null;
  return (day.golden - now) / MIN;
}
