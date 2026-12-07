/**
 * Dawn: the bar is a lamp that matches the sky outside.
 *
 * One frame comes from one Snapshot (day.ts). The front is a pixel buffer cut into XPM2 column strips (the firmware
 * allows 32 colours an image and a sunset has more); the back is a list of lines (back.ts). Everything the sky needs
 * is computed on the bar: the NOAA sun equations, the OKLab interpolation, the moon's phase.
 *
 * The place, in order: the `location` setting, else the last place in localStorage, else get.geojs.io, else a demo
 * place that the back labels DEMO PLACE. Clouds come from Open-Meteo once an hour and are dropped when they fail.
 */
import type { TextElement, RectangleElement, XpmBitmapElement } from "@busy-app/busy-lib";
import { device } from "@shared/device";
import { loadValues } from "@shared/settings";
import manifest from "./appmeta/manifest.json";
import { DAY, MIN, elevationAt } from "./sun.ts";
import {
  PREVIEW_MS,
  localTimeOfDay,
  nextAlarm,
  parseTime,
  parseWakeLength,
  previewU,
  riseProgress,
  viewOf,
  type Mode,
  type Settings,
  type Snapshot,
  type View,
} from "./day.ts";
import { backFor } from "./back.ts";
import { BLANK_XPM, renderScene, toStrips } from "./render.ts";
import { DEMO_PLACE, GEO_URL, clockOffset, decodePlace, encodePlace, fixedPlace, parseGeo, type Place } from "./place.ts";

const APP = manifest.id;
const PLACE_KEY = "dawn.place";

/** The sky changes slowly: a minute is plenty by day. Night adds a slow twinkle. */
const DAY_TICK_MS = 60_000;
const NIGHT_TICK_MS = 2_500;
/** A sunrise redraws every 2 s; the preview and the lamp meter as fast as a redraw allows. */
const RISE_TICK_MS = 2_000;
const FAST_TICK_MS = 300;
const WEATHER_MS = 60 * 60 * 1000;
/** A wheel notch is this much lamp, and the lamp is never left below LAMP_MIN. */
const LAMP_STEP = 5;
const LAMP_MIN = 5;
/** The meter stays on the front this long after the last turn. */
const METER_HOLD_MS = 1_500;
/** The green press under Start when a sunrise begins. */
const FLASH_MS = 420;
/** The sky takes the light back after the lamp: a short lift from the horizon, so the press is seen. */
const SETTLE_MS = 700;
/** The backlight starts here during a wake-up, and climbs to the lamp's own level at the alarm. */
const RISE_BRIGHTNESS = 4;

const report = (err: unknown): void => {
  console.error(`${APP}: ${err instanceof Error ? err.message : String(err)}`);
};

interface State {
  settings: Settings;
  place: Place;
  cloud: number;
  /** What the backlight has right now, so a redraw only sends a change. */
  brightness: number;
  /** The level the lamp returns to after a sunrise. */
  lamp: number;
  armed: boolean;
  mode: Mode;
  /** When the running sunrise began, for the preview's clock. */
  modeStarted: number;
  /** When the wheel last turned, so the meter can go away by itself. */
  lampAt: number;
  flashUntil: number;
  /** Until when the sky is taking the light back after the lamp. */
  settleUntil: number;
  /** The lamp level the sky is taking back. */
  settleLevel: number;
  twinkle: number;
  lastWeather: number;
  stopped: boolean;
}

type El = TextElement | RectangleElement | XpmBitmapElement;

const PARK = 4000;

function settingsOf(values: Record<string, unknown> | null): Settings {
  const v = values ?? {};
  return {
    wakeTime: parseTime(v.wake_time),
    wakeLength: parseWakeLength(v.wake_length),
    birdsong: v.birdsong !== false,
    weather: v.weather !== false,
  };
}

// ---------- Elements ----------

function parkText(id: string): TextElement {
  return {
    id,
    type: "text",
    x: -PARK,
    y: -PARK,
    align: "top_left",
    text: "",
    font: "small",
    color: "#00000000",
    display: "back",
    z_index: 1,
  } as TextElement;
}

function parkStrip(id: string): XpmBitmapElement {
  return { id, type: "xpmbitmap", x: -PARK, y: -PARK, align: "top_left", data: BLANK_XPM, z_index: 0 } as XpmBitmapElement;
}

/** The front as column strips, each inside the firmware's 32-colour limit. Measured worst case is 11 (a sunrise). */
const MAX_STRIPS = 12;

function frontElements(pixels: readonly number[]): El[] {
  const strips = toStrips(pixels);
  const out: El[] = [];
  for (let i = 0; i < MAX_STRIPS; i++) {
    const s = strips[i];
    out.push(
      s
        ? ({
            id: `s${i}`,
            type: "xpmbitmap",
            x: s.x,
            y: 0,
            align: "top_left",
            data: s.data,
            z_index: 0,
          } as XpmBitmapElement)
        : parkStrip(`s${i}`),
    );
  }
  return out;
}

function backElements(lines: readonly ReturnType<typeof backFor>[number][]): El[] {
  return lines.map((l) =>
    l.kind === "text"
      ? ({
          id: l.id,
          type: "text",
          text: l.text,
          font: l.font,
          color: l.color,
          x: l.x,
          y: l.y,
          align: "top_left",
          display: "back",
          z_index: 1,
        } as TextElement)
      : ({
          id: l.id,
          type: "rectangle",
          x: l.x,
          y: l.y,
          width: l.width,
          height: l.height,
          fill: "solid",
          fill_colors: [l.color],
          border_width: 0,
          display: "back",
          z_index: 0,
        } as RectangleElement),
  );
}

// ---------- The app ----------

function main(): void {
  const cached = decodePlace(localStorage.getItem(PLACE_KEY));
  const st: State = {
    settings: settingsOf(null),
    place: cached ?? DEMO_PLACE,
    cloud: 0,
    brightness: 0,
    lamp: 100,
    armed: false,
    mode: { kind: "sky" },
    modeStarted: Date.now(),
    lampAt: 0,
    flashUntil: 0,
    settleUntil: 0,
    settleLevel: 100,
    twinkle: 0,
    lastWeather: 0,
    stopped: false,
  };

  let tickTimer: ReturnType<typeof setTimeout> | null = null;
  let previewTimer: ReturnType<typeof setTimeout> | null = null;
  let painting = false;
  let repaint = false;
  let drawnStrips = MAX_STRIPS;
  let drawnBack = new Set<string>();

  // ---------- Frames ----------

  function snapshot(): Snapshot {
    const now = Date.now();
    const mode = st.mode;
    return {
      place: st.place,
      now,
      at: mode.kind === "travel" ? mode.at : now,
      mode,
      armed: st.armed,
      settings: st.settings,
      cloud: st.cloud,
      brightness: st.brightness,
    };
  }

  function viewFor(s: Snapshot): View {
    const v = viewOf(s, st.twinkle);
    if (s.mode.kind === "lamp") return { ...v, meter: s.mode.value };
    if (Date.now() < st.flashUntil) return { ...v, startFlash: 1 };
    const settleLeft = st.settleUntil - Date.now();
    if (settleLeft > 0) return { ...v, settle: { k: settleLeft / SETTLE_MS, level: st.settleLevel } };
    return v;
  }

  async function paint(): Promise<void> {
    if (painting) {
      repaint = true;
      return;
    }
    painting = true;
    try {
      do {
        repaint = false;
        if (st.stopped) break;
        const s = snapshot();
        const view = viewFor(s);
        const pixels = renderScene({
          elevation: view.elevation,
          cloud: view.cloud,
          stars: view.stars,
          twinklePhase: view.twinklePhase,
          body: view.body,
          armed: view.armed,
          words: view.words,
          meter: view.meter,
          reveal: view.reveal,
          startFlash: view.startFlash,
          settle: view.settle,
        });
        const front = frontElements(pixels);
        const back = backElements(backFor(s, view));
        const elements: El[] = [...front, ...back];

        // Park what this frame leaves out, so a mode change never leaves a ghost line behind.
        for (let i = front.length; i < drawnStrips; i++) elements.push(parkStrip(`s${i}`));
        const keep = new Set(back.map((e) => e.id));
        for (const id of drawnBack) if (!keep.has(id)) elements.push(parkText(id));
        drawnStrips = front.length;
        drawnBack = keep;

        await device.DisplayDraw({ application_name: APP, priority: 50, elements });
        await setBrightness(targetBrightness(s));
      } while (repaint);
    } catch (err) {
      report(err);
    } finally {
      painting = false;
    }
  }

  /** A sunrise runs the backlight from the lowest step to the lamp's own level; everything else leaves it alone. */
  function targetBrightness(s: Snapshot): number {
    if (s.mode.kind !== "rise") return st.lamp;
    const u = Math.max(0, Math.min(1, s.mode.u));
    const k = u * u * 0.55 + u * 0.45;
    return Math.round(RISE_BRIGHTNESS + (st.lamp - RISE_BRIGHTNESS) * k);
  }

  async function setBrightness(want: number): Promise<void> {
    const value = Math.max(1, Math.min(100, Math.round(want)));
    if (value === st.brightness) return;
    st.brightness = value;
    try {
      await device.DisplayBrightnessSet({ value });
    } catch (err) {
      // A refused brightness must not stop the sky.
      report(err);
    }
  }

  // ---------- Ticking ----------

  function tickMs(): number {
    if (st.mode.kind === "rise") return RISE_TICK_MS;
    if (st.mode.kind === "travel") return FAST_TICK_MS;
    if (st.mode.kind === "lamp") return FAST_TICK_MS;
    // The settle after the lamp is short and must be seen; it ends back on the slow clock.
    if (settling()) return FAST_TICK_MS;
    const now = Date.now();
    // The twinkle is ambient, a few dim pixels, and only once the stars are out.
    return elevationAt(now, st.place.lat, st.place.lon) < -6 ? NIGHT_TICK_MS : DAY_TICK_MS;
  }

  function schedule(): void {
    if (st.stopped) return;
    if (tickTimer !== null) clearTimeout(tickTimer);
    tickTimer = setTimeout(onTick, tickMs());
  }

  function onTick(): void {
    tickTimer = null;
    if (st.stopped) return;
    const now = Date.now();
    st.twinkle = st.twinkle >= 0.99 ? 0 : Math.min(1, st.twinkle + 0.21);
    if (st.mode.kind === "lamp" && now - st.lampAt > METER_HOLD_MS) st.mode = { kind: "sky" };

    if (st.armed && st.mode.kind === "sky") {
      const alarm = nextAlarm(now, st.place.offset, st.settings.wakeTime);
      const u = riseProgress(now, alarm, st.settings.wakeLength);
      // u === 1 is the alarm instant itself: the sunrise has already finished, so nothing to start.
      if (u !== null && u < 1) beginRise(alarm, false, now);
    }

    if (st.mode.kind === "rise") {
      const mode = st.mode;
      const u = mode.preview ? previewU(now - st.modeStarted) : riseProgress(now, mode.alarm, st.settings.wakeLength);
      // A preview holds its finished sunrise until its own 20 s timer ends it; the alarm's own end is the alarm time.
      if (u === null || (!mode.preview && u >= 1)) {
        st.mode = { kind: "sky" };
        if (!mode.preview && u !== null) void playBirdsong();
      } else {
        st.mode = { ...mode, u };
      }
    }

    if (st.settings.weather && now - st.lastWeather > WEATHER_MS) void refreshWeather();
    void paint().then(schedule, schedule);
  }

  function beginRise(alarm: number, preview: boolean, now: number): void {
    st.mode = { kind: "rise", u: 0, alarm, preview };
    st.modeStarted = now;
    st.flashUntil = now + FLASH_MS;
    if (previewTimer !== null) clearTimeout(previewTimer);
    previewTimer = null;
    if (preview) {
      previewTimer = setTimeout(() => {
        previewTimer = null;
        if (st.stopped || st.mode.kind !== "rise" || !st.mode.preview) return;
        st.mode = { kind: "sky" };
        void paint().then(schedule, schedule);
      }, PREVIEW_MS);
    }
    // A press has to show within one frame, so the first frame of the sunrise is drawn now, not on the next tick.
    void paint().then(schedule, schedule);
  }

  function endRise(): void {
    if (st.mode.kind !== "rise") return;
    st.mode = { kind: "sky" };
    if (previewTimer !== null) clearTimeout(previewTimer);
    previewTimer = null;
    st.brightness = 0; // the next paint sends the lamp's own level again
    void stopAudio();
    void paint().then(schedule, schedule);
  }

  // ---------- Sound ----------

  async function playBirdsong(): Promise<void> {
    if (!st.settings.birdsong) return;
    try {
      await device.AudioPlay({ application_name: APP, path: "sounds/dawn.snd" });
    } catch (err) {
      report(err);
    }
  }

  async function stopAudio(): Promise<void> {
    try {
      await device.AudioStop({});
    } catch {
      // Nothing was playing: the bar answers 410, and that is not an error worth a log line.
    }
  }

  // ---------- Place and weather ----------

  /** The place with the bar's own UTC offset: neither the IP lookup nor the setting carries one. */
  async function withClock(place: Place): Promise<Place> {
    try {
      const res = await fetch("http://localhost/api/time");
      const offset = clockOffset(((await res.json()) as { timestamp?: unknown }).timestamp);
      return offset === null ? place : { ...place, offset };
    } catch (err) {
      report(err);
      return place;
    }
  }

  async function findPlace(): Promise<void> {
    if (st.place.source !== "demo") return;
    try {
      const res = await fetch(GEO_URL);
      if (!res.ok) throw new Error(`place HTTP ${res.status}`);
      const geo = parseGeo(await res.json());
      if (geo === null) throw new Error("place: no coordinates in the answer");
      // The IP lookup gives no UTC offset, so the clocks use the bar's own.
      const found = await withClock(geo);
      st.place = found;
      try {
        localStorage.setItem(PLACE_KEY, encodePlace(found));
      } catch (err) {
        report(err);
      }
      void paint().then(schedule, schedule);
    } catch (err) {
      // No network, or no usable answer: the demo place stays and the back says DEMO PLACE.
      report(err);
    }
    void refreshWeather();
  }

  async function refreshWeather(): Promise<void> {
    if (st.stopped || !st.settings.weather) return;
    st.lastWeather = Date.now();
    const url =
      "https://api.open-meteo.com/v1/forecast" +
      `?latitude=${st.place.lat.toFixed(2)}&longitude=${st.place.lon.toFixed(2)}&current=cloud_cover`;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`weather HTTP ${res.status}`);
      const body = (await res.json()) as { current?: { cloud_cover?: unknown } };
      const cc = body?.current?.cloud_cover;
      if (typeof cc === "number" && isFinite(cc)) {
        st.cloud = Math.max(0, Math.min(1, cc / 100));
        void paint().then(schedule, schedule);
      }
    } catch (err) {
      // Clear sky stands in: working with no data is the app's whole point.
      report(err);
    }
  }

  // ---------- Controls ----------

  function lampStep(delta: number): void {
    const next = Math.max(LAMP_MIN, Math.min(100, st.lamp + delta * LAMP_STEP));
    st.lamp = next;
    st.mode = { kind: "lamp", value: next };
    st.lampAt = Date.now();
    void paint().then(schedule, schedule);
  }

  /** The wheel during time travel moves the sky ten minutes a notch, inside the local day. */
  function scrub(delta: number): void {
    const now = Date.now();
    const base = st.mode.kind === "travel" ? st.mode.at : now;
    const dayStart = localTimeOfDay(now, st.place.offset, 0);
    const at = Math.max(dayStart, Math.min(dayStart + DAY - MIN, base + delta * 10 * MIN));
    st.mode = { kind: "travel", at };
    st.lampAt = now;
    void paint().then(schedule, schedule);
  }

  function toSky(): void {
    // Leaving the lamp gives the sky the light back for a moment, so the press has an answer.
    if (st.mode.kind === "lamp") {
      st.lampAt = 0;
      st.settleLevel = st.lamp;
      st.settleUntil = Date.now() + SETTLE_MS;
    }
    st.mode = { kind: "sky" };
    void paint().then(schedule, schedule);
  }

  /** The short settle is ambient but must not wait for the next minute tick. */
  function settling(): boolean {
    return st.settleUntil > Date.now();
  }

  const unbind = listen("input", (event) => {
    if (st.stopped) return;
    const action = event.action;

    if (event.key === "back") {
      if (action !== "short") return;
      if (st.mode.kind !== "sky") {
        if (st.mode.kind === "rise") endRise();
        else toSky();
        return;
      }
      st.stopped = true;
      if (tickTimer !== null) clearTimeout(tickTimer);
      if (previewTimer !== null) clearTimeout(previewTimer);
      void stopAudio();
      setTimeout(unbind, 0);
      return;
    }

    if (event.key === "encoder") {
      const delta = event.delta !== undefined && event.delta < 0 ? -1 : 1;
      if (st.mode.kind === "travel") scrub(delta);
      else if (st.mode.kind !== "rise") lampStep(delta);
      return;
    }

    if (event.key === "ok") {
      if (action === "long") {
        if (st.mode.kind === "rise") endRise();
        else {
          st.armed = !st.armed;
          toSky();
        }
        return;
      }
      if (action !== "short") return;
      if (st.mode.kind === "sky") {
        st.mode = { kind: "travel", at: Date.now() };
        void paint().then(schedule, schedule);
      } else if (st.mode.kind !== "rise") {
        toSky();
      }
      return;
    }

    if (event.key === "start" && action === "short") {
      if (st.mode.kind === "rise") {
        endRise();
        return;
      }
      beginRise(nextAlarm(Date.now(), st.place.offset, st.settings.wakeTime), true, Date.now());
    }
  });

  // ---------- Start ----------

  void (async () => {
    try {
      // A place cached by an older run may carry a wrong offset: re-read it from the bar's clock.
      st.place = await withClock(st.place);
      const values = (await loadValues()) as Record<string, unknown> | null;
      st.settings = settingsOf(values);
      const fixed = fixedPlace((values ?? {}).location);
      if (fixed !== null) {
        st.place = await withClock(fixed);
        try {
          localStorage.setItem(PLACE_KEY, encodePlace(fixed));
        } catch (err) {
          report(err);
        }
      }
    } catch (err) {
      report(err);
    }
    try {
      const info = await device.DisplayBrightnessGet();
      const raw = (info as { value?: unknown } | null)?.value;
      const v = typeof raw === "number" ? raw : Number(raw);
      if (isFinite(v) && v >= 1) st.lamp = Math.min(100, Math.round(v));
    } catch (err) {
      report(err);
    }
    st.brightness = 0;
    await paint();
    schedule();
    // A known place still needs its clouds; otherwise only the lookup can start them.
    if (st.place.source !== "demo") void refreshWeather();
    else void findPlace();
    // An armed wake-up that already began while the app was closed still runs to the alarm.
    if (st.armed) {
      const now = Date.now();
      const alarm = nextAlarm(now, st.place.offset, st.settings.wakeTime);
      const u = riseProgress(now, alarm, st.settings.wakeLength);
      if (u !== null && u < 1) beginRise(alarm, false, now);
    }
  })();
}

void LAMP_STEP;

main();
