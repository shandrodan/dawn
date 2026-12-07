/**
 * Colour math. All mixing happens in OKLab (https://bottosson.github.io/posts/oklab/): an RGB mix of blue and orange
 * goes muddy brown, an OKLab one does not. The last step, `led`, turns an sRGB colour into what the panel gets.
 */

export type Lab = readonly [number, number, number];
/** 0xRRGGBB. */
export type Rgb = number;

/**
 * Gamma applied on the way to the LEDs. Mild on purpose: it deepens the pastels without turning dusk black.
 * Tune on a real device.
 */
export const LED_GAMMA = 1.2;
/** The brightest channel of a lit pixel is never below this, so dim skies hold steady instead of flickering. */
export const MIN_LEVEL = 10;
/** A channel dimmer than this is switched off. */
export const MIN_CHANNEL = 3;

const toLinear = (c: number): number => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

const toSrgb = (v: number): number => {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(c * 255)));
};

export const rgbOf = (hex: string): Rgb => parseInt(hex.slice(1, 7), 16);

export const hexOf = (rgb: Rgb): string => "#" + (0x1000000 + rgb).toString(16).slice(1).toUpperCase();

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

export const lab = (hex: string): Lab => labOf(rgbOf(hex));

export function rgbFromLab(c: Lab): Rgb {
  const l = (c[0] + 0.3963377774 * c[1] + 0.2158037573 * c[2]) ** 3;
  const m = (c[0] - 0.1055613458 * c[1] - 0.0638541728 * c[2]) ** 3;
  const s = (c[0] - 0.0894841775 * c[1] - 1.291485548 * c[2]) ** 3;
  return (
    (toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) << 16) |
    (toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) << 8) |
    toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707627010 * s)
  );
}

export function mix(a: Lab, b: Lab, t: number): Lab {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

const gammaTable: number[] = [];
function gamma(v: number): number {
  let out = gammaTable[v];
  if (out === undefined) out = gammaTable[v] = Math.round(255 * Math.pow(v / 255, LED_GAMMA));
  return out;
}

/** Gamma and the minimum level. Black stays black. */
export function led(rgb: Rgb): Rgb {
  if (rgb === 0) return 0;
  let r = gamma((rgb >> 16) & 255);
  let g = gamma((rgb >> 8) & 255);
  let b = gamma(rgb & 255);
  const top = Math.max(r, g, b);
  if (top < MIN_LEVEL) {
    const k = top === 0 ? 0 : MIN_LEVEL / top;
    r = Math.round(r * k);
    g = Math.round(g * k);
    b = Math.round(b * k);
    if (top === 0) b = MIN_LEVEL;
  }
  if (r < MIN_CHANNEL) r = 0;
  if (g < MIN_CHANNEL) g = 0;
  if (b < MIN_CHANNEL) b = 0;
  return (r << 16) | (g << 8) | b;
}

/** A straight scale towards black, for outlines and shades of one hue. */
export function shade(rgb: Rgb, k: number): Rgb {
  return (
    (Math.round(((rgb >> 16) & 255) * k) << 16) |
    (Math.round(((rgb >> 8) & 255) * k) << 8) |
    Math.round((rgb & 255) * k)
  );
}
