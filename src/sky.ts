/**
 * Sky colour from sun elevation. Three stops per key point: the top row, a middle stop (so a blue-to-amber sky does
 * not pass through grey) and the horizon row. Between key points and between rows, colours are mixed in OKLab.
 */
import { lab, mix, type Lab } from "./color.ts";

export interface KeyPoint {
  /** Sun elevation, degrees. */
  el: number;
  top: string;
  mid: string;
  horizon: string;
}

/** Authored as LED colours: deeper and more saturated than a screen sky, because a panel washes pastels out. */
export const KEYS: readonly KeyPoint[] = [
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

const LABS = KEYS.map((k) => [lab(k.top), lab(k.mid), lab(k.horizon)] as const);

/** Share of the height, from the top, where the middle stop sits. */
const MID_AT = 0.56;

/** The three stops at an elevation. */
export function skyStops(el: number): [Lab, Lab, Lab] {
  let i = 0;
  while (i < KEYS.length - 2 && el > KEYS[i + 1].el) i++;
  const t = Math.max(0, Math.min(1, (el - KEYS[i].el) / (KEYS[i + 1].el - KEYS[i].el)));
  return [mix(LABS[i][0], LABS[i + 1][0], t), mix(LABS[i][1], LABS[i + 1][1], t), mix(LABS[i][2], LABS[i + 1][2], t)];
}

/** Clouds: colour drains away and the sky flattens towards one grey. `cloud` is 0 to 1. */
export function overcast(c: Lab, mean: number, cloud: number): Lab {
  if (cloud <= 0) return c;
  const chroma = 1 - 0.82 * cloud;
  const L = (c[0] + (mean - c[0]) * 0.45 * cloud) * (1 - 0.1 * cloud);
  return [L, c[1] * chroma, c[2] * chroma];
}

/** One colour per row, top to bottom. Row 15 is the horizon. */
export function skyRows(el: number, cloud = 0): Lab[] {
  const [top, middle, horizon] = skyStops(el);
  const mean = (top[0] + middle[0] + horizon[0]) / 3;
  const rows: Lab[] = [];
  for (let y = 0; y < 16; y++) {
    const t = y / 15;
    const c = t < MID_AT ? mix(top, middle, t / MID_AT) : mix(middle, horizon, Math.pow((t - MID_AT) / (1 - MID_AT), 1.15));
    rows.push(overcast(c, mean, cloud));
  }
  return rows;
}

/** How visible the stars are: none above civil twilight, all of them below nautical. */
export function starLight(el: number, cloud = 0): number {
  return Math.max(0, Math.min(1, (-6 - el) / 6)) * (1 - 0.85 * cloud);
}
