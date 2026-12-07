/**
 * Where on Earth the bar is. Pure parsing here; the fetch and the cache live in main.ts, because the runtime's
 * localStorage is the caller's business.
 *
 * The `location` setting is a geolocation field: `auto` gives an app no coordinates at all, so a fixed place is
 * used when one is set, else the IP lookup (get.geojs.io, 357 bytes), else a demo place that the back names as one.
 */
export const GEO_URL = "https://get.geojs.io/v1/ip/geo.json";

export interface Place {
  readonly lat: number;
  readonly lon: number;
  /** MINUTES east of UTC. The sun's position needs UTC, and so does every clock the back shows. */
  readonly offset: number;
  /** Capitals, ASCII, short enough for the back's header. */
  readonly name: string;
  /** Where it came from: the settings, the IP lookup, or the built-in demo place. */
  readonly source: "fixed" | "ip" | "demo";
}

/** London: a real sky on a real date, and the back says DEMO so nobody mistakes it for theirs. */
export const DEMO_PLACE: Place = { lat: 51.51, lon: -0.13, offset: 0, name: "DEMO", source: "demo" };

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

const ACCENTS = "AAAAAAACEEEEIIIIDNOOOOOxOUUUUYTSAAAAAAACEEEEIIIIDNOOOOO/OUUUUYTY";

/** A name the device fonts can draw: accents dropped, other scripts removed, capitals, at most 12 characters. */
export function placeName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 32 && code < 127) out += raw.charAt(i);
    else if (code >= 0xc0 && code <= 0xff) out += ACCENTS.charAt(code - 0xc0);
  }
  return out.replace(/\s+/g, " ").trim().toUpperCase().slice(0, 12).trim();
}

function coordinate(value: unknown, limit: number): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value !== "" ? Number(value) : NaN;
  return isFinite(n) && Math.abs(n) <= limit ? n : null;
}

/** Minutes east of UTC, clamped to the real range of civil time (-12 h to +14 h). */
export function offsetMinutes(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value !== "" ? Number(value) : NaN;
  if (!isFinite(n) || Math.abs(n) > 14 * 60) return null;
  return Math.round(n);
}

/** The `location` setting when it is a fixed place with coordinates; null in auto mode. */
export function fixedPlace(setting: unknown): Place | null {
  const loc = record(setting);
  if (loc.mode !== "fixed") return null;
  const lat = coordinate(loc.lat, 90);
  const lon = coordinate(loc.lon, 180);
  if (lat === null || lon === null) return null;
  return {
    lat,
    lon,
    offset: offsetMinutes(loc.offset) ?? 0,
    name: placeName(loc.name) || "MY PLACE",
    source: "fixed",
  };
}

/**
 * The IP lookup's answer. Latitude, longitude and utc_offset arrive as strings, and "nil" when unknown.
 * The offset is what makes the sun's clock right, so the answer is usable only when all three are there.
 */
export function parseGeo(body: unknown): Place | null {
  const g = record(body);
  const lat = coordinate(g.latitude, 90);
  const lon = coordinate(g.longitude, 180);
  if (lat === null || lon === null) return null;
  const offset = offsetMinutes(g.utc_offset === undefined ? 0 : g.utc_offset);
  if (offset === null) return null;
  return {
    lat,
    lon,
    offset,
    name: placeName(g.city) || placeName(g.country) || "NEAR YOU",
    source: "ip",
  };
}

/** What localStorage keeps: coordinates small, so the write is one short string. */
export function encodePlace(place: Place): string {
  return `${place.name}|${place.lat.toFixed(2)}|${place.lon.toFixed(2)}|${place.offset}|${place.source}`;
}

export function decodePlace(text: string | null): Place | null {
  if (!text) return null;
  const parts = text.split("|");
  if (parts.length !== 5) return null;
  const lat = coordinate(parts[1], 90);
  const lon = coordinate(parts[2], 180);
  const offset = offsetMinutes(parts[3]);
  const source = parts[4];
  if (lat === null || lon === null || offset === null) return null;
  if (source !== "fixed" && source !== "ip" && source !== "demo") return null;
  return { lat, lon, offset, name: placeName(parts[0]) || "NEAR YOU", source };
}

/** Minutes east of UTC from the bar's own clock, `GET /api/time` ("2026-12-08T01:07:41+02:00"); null if absent. */
export function clockOffset(timestamp: unknown): number | null {
  if (typeof timestamp !== "string") return null;
  if (/Z$/.test(timestamp)) return 0;
  const m = /([+-])(\d\d):?(\d\d)$/.exec(timestamp);
  if (!m) return null;
  return offsetMinutes((m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])));
}
