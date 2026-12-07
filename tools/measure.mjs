// Reads a screenshot PNG and reports what the check runs on: lit pixels, the right-edge column, and the colours.
import { decodePng } from "../../../tools/mockbar/png.mjs";

/** Counts pixels that are not black, and the brightest channel of each. */
export function measure(bytes) {
  const { width, height, data } = decodePng(bytes);
  let lit = 0;
  let brightest = 0;
  let sum = 0;
  const colors = new Set();
  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    if (r + g + b > 0) {
      lit++;
      colors.add((r << 16) | (g << 8) | b);
    }
    brightest = Math.max(brightest, r, g, b);
    sum += (r + g + b) / 3;
  }
  return { width, height, lit, total: width * height, brightest, colors: colors.size, mean: sum / (width * height) };
}

/** The pixel at one place, as #RRGGBB. */
export function pixelAt(bytes, x, y) {
  const { width, data } = decodePng(bytes);
  const i = (y * width + x) * 4;
  return (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
}

/** True when the outermost row or column holds a lit pixel: a frame that touches the edge. */
export function touchesEdge(bytes) {
  const { width, height, data } = decodePng(bytes);
  const on = (x, y) => {
    const i = (y * width + x) * 4;
    return data[i] + data[i + 1] + data[i + 2] > 0;
  };
  const hits = [];
  for (let x = 0; x < width; x++) {
    if (on(x, 0)) hits.push(`top x${x}`);
    if (on(x, height - 1)) hits.push(`bottom x${x}`);
  }
  for (let y = 0; y < height; y++) {
    if (on(0, y)) hits.push(`left y${y}`);
    if (on(width - 1, y)) hits.push(`right y${y}`);
  }
  return hits;
}
