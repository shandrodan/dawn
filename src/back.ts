/**
 * The back screen: 148 x 80 of text, the right 12 px left to the firmware. Pure: a snapshot goes in, lines come out,
 * so a test can read them without a device.
 *
 * DESIGN.md's rules: a grey caption top left, a short status top right, a barely lit divider, white content, and a
 * footer that names the controls. No glow, no fill, never `tiny`.
 */
import { sunDay, type SunDay } from "./sun.ts";
import { clock, goldenIn, moonWord, nextAlarm, riseStart, type Snapshot, type View } from "./day.ts";

export const BACK_W = 148;

export type BackFont = "small" | "normal" | "bold" | "large";

export interface BackLine {
  readonly id: string;
  readonly kind: "text";
  readonly text: string;
  readonly font: BackFont;
  readonly color: string;
  readonly x: number;
  readonly y: number;
}

export interface BackRule {
  readonly id: string;
  readonly kind: "rule";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: string;
}

export type BackEl = BackLine | BackRule;

const WHITE = "#FFFFFFFF";
const GREY = "#888888FF";
const DIM = "#333333FF";
/** The inset panel behind the main line: a #111111 field with a #222222 lit top edge. */
const PANEL = "#111111FF";
const PANEL_EDGE = "#222222FF";

/** Minutes as the shortest sensible phrase: "IN 38 MIN", "IN 4 H 10", "NOW". */
export function inPhrase(minutes: number): string {
  if (minutes < 1) return "NOW";
  if (minutes < 60) return `IN ${Math.round(minutes)} MIN`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes - h * 60);
  return m === 0 ? `IN ${h} H` : `IN ${h} H ${m}`;
}

/** The sun's height in three characters plus a word, because the device fonts have no degree sign. */
export function sunHeight(el: number): string {
  const n = Math.round(el);
  return n >= 0 ? `SUN ${n} UP` : `SUN ${-n} DOWN`;
}

/** What the sun does next on the front's line, and when. */
export function sunEvent(day: SunDay, now: number, offsetMin: number): { main: string; sub: string } {
  if (day.set === null) return { main: "POLAR DAY", sub: day.rise === null ? "NO NIGHT" : "NO SUNSET" };
  if (now >= day.set) {
    return { main: `RISE ${clock(day.rise ?? day.set, offsetMin)}`, sub: "AFTER SUNSET" };
  }
  const g = goldenIn(day, now);
  return {
    main: `SETS ${clock(day.set, offsetMin)}`,
    sub: g !== null && g > 0 ? `GOLDEN ${inPhrase(g)}` : "GOLDEN HOUR DONE",
  };
}

/** Every line and rule on the back for one snapshot, top to bottom. */
export function backFor(s: Snapshot, view: View): BackEl[] {
  const out: BackEl[] = [];
  const line = (id: string, text: string, x: number, y: number, font: BackFont, color: string): void => {
    out.push({ id, kind: "text", text, font, color, x, y });
  };
  const rule = (id: string, y: number): void => {
    out.push({ id, kind: "rule", x: 2, y, width: BACK_W - 4, height: 1, color: DIM });
  };
  const footer = (start: string): void => {
    rule("f_rule", 62);
    line("f1", start, 2, 66, "small", GREY);
    line("f2", "BACK: QUIT", BACK_W - 2 - 50, 66, "small", GREY);
  };
  // The main line sits in an inset panel: a #111111 field, a #222222 lit top edge, and a 1 px shadow
  // under the text itself. Same ids in every state, so nothing has to be parked.
  const panel = (): void => {
    out.push({ id: "p_top", kind: "rule", x: 2, y: 16, width: BACK_W - 4, height: 1, color: PANEL_EDGE });
    out.push({ id: "p_fill", kind: "rule", x: 2, y: 17, width: BACK_W - 4, height: 17, color: PANEL });
    out.push({ id: "p_shadow", kind: "rule", x: 3, y: 34, width: BACK_W - 6, height: 1, color: "#0A0A0AFF" });
  };

  // Header: the app, and where the sky is. DEMO is labelled as such, never passed off as the person's own place.
  const where = s.place.source === "demo" ? "DEMO PLACE" : s.place.name;
  line("h_l", "DAWN", 2, 2, "small", GREY);
  line("h_r", where, BACK_W - 2 - where.length * 5, 2, "small", GREY);
  rule("h_rule", 13);

  const day = sunDay(s.at, s.place.lat, s.place.lon, s.place.offset);
  const mode = s.mode;
  panel();

  if (mode.kind === "rise") {
    const starts = riseStart(mode.alarm, s.settings.wakeLength);
    line("big", mode.preview ? "PREVIEW" : "WAKE UP", 4, 21, "large", WHITE);
    line("l1", mode.preview ? "20 SECOND SUNRISE" : `FROM ${clock(starts, s.place.offset)}`, 2, 40, "bold", WHITE);
    line("l2", mode.u >= 1 ? (mode.preview ? "DAWN" : "GOOD MORNING") : "SUNRISE RUNNING", 2, 54, "small", GREY);
    footer("START: STOP");
    return out;
  }

  if (mode.kind === "travel") {
    line("big", clock(mode.at, s.place.offset), 4, 21, "large", WHITE);
    line("l1", sunHeight(view.elevation), 2, 38, "bold", WHITE);
    line("l2", sunEvent(day, mode.at, s.place.offset).main, 2, 52, "small", GREY);
    footer("OK: BACK TO NOW");
    return out;
  }

  if (mode.kind === "lamp") {
    line("big", `LAMP ${Math.round(mode.value)}`, 4, 21, "large", WHITE);
    line("l1", "TURN THE WHEEL", 2, 42, "small", GREY);
    line("l2", "OK: DONE", 2, 54, "small", GREY);
    footer("OK: DONE");
    return out;
  }

  if (s.armed) {
    const alarm = nextAlarm(s.now, s.place.offset, s.settings.wakeTime);
    line("big", `WAKE ${clock(alarm, s.place.offset)}`, 4, 21, "large", WHITE);
    line("l1", `SUNRISE ${clock(riseStart(alarm, s.settings.wakeLength), s.place.offset)}`, 2, 38, "bold", WHITE);
    line("l2", s.settings.birdsong ? "BIRDSONG AT THE END" : "SILENT", 2, 52, "small", GREY);
    footer("HOLD OK: DISARM");
    return out;
  }

  line("big", sunHeight(view.elevation), 4, 21, "large", WHITE);
  const ev = sunEvent(day, s.now, s.place.offset);
  if (view.elevation < -0.5) {
    line("l1", view.body?.kind === "moon" ? moonWord(view.body.phase) : "NO MOON UP", 2, 38, "bold", WHITE);
    line("l2", day.rise === null ? "POLAR NIGHT" : `RISE ${clock(day.rise, s.place.offset)}`, 2, 52, "small", GREY);
  } else {
    line("l1", ev.main, 2, 38, "bold", WHITE);
    line("l2", ev.sub, 2, 52, "small", GREY);
  }
  footer("HOLD OK: WAKE");
  return out;
}
