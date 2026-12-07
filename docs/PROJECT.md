# Dawn

The bar becomes a light that matches the sky outside. The front glows the colour the sky is right
now where you are: pale blue at noon, amber at sunset, deep indigo in twilight, near black at night.
A small sun dot tracks across the screen. At night it becomes a wake-up light: before your alarm it
slowly brightens through the colours of a real sunrise, with birdsong at the end.

Status: idea, nothing built. From the weak-category ideation of 2026-12-07.

Category: `smart-home` (the category lists lights).

ID: `io.github.shandrodan.dawn` (25 characters).

## Concept

- A window for a windowless room, as light, not as a picture. In a dim office or bedroom the bar lights
  the wall in the colour of the hour.
- Everything is computed: sun position from date, time and place, sky colour from sun elevation. No
  data feed is needed for the core.
- The wake-up light is the same model run forward: the sunrise it plays is the shape of a real one.

## The first 5 seconds (what a judge sees)

1. The front fills with the colour of the sky outside right now, as a soft vertical gradient (lighter
   at the horizon row, deeper at the top).
2. A 2 px sun (or moon) sits at its real position along the day, with the horizon as the bottom row.
3. The back says what it shows: `SUN 14° · SETS 16:02 · GOLDEN HOUR IN 38 MIN`.

At night, a judge sees the stars: a few pixels twinkle in deep blue, and the moon in its real phase.

## Why the desk beats the phone

A phone screen can't be a lamp you leave on. The bar is always on and faces the room, so it lights
the space, and the wake-up light needs no extra device. Sunrise lamps cost 50-150 €.

## Catalog gap (evidence)

No catalog app matches wake light, sunrise alarm, circadian or sky colour as light (searched
2026-12-07 across 307 profiles and the PRs up to #420). Nearest: `sixlainer.desklight` (#238) dims a
Home Assistant lamp and needs a token; `laitos-collab.sunclock` (#365) draws the sun and moon beside a
clock; `dev.luiswo.daylight` (#179) shows day length. None of them uses the bar itself as the light.

## The sky model

- **Sun position:** the NOAA solar position equations (declination, equation of time, hour angle):
  elevation and azimuth to within about 0.1°, in about 60 lines of JS. Moon phase from the synodic
  month.
- **Sky colour from sun elevation**, interpolated in OKLab between key points:

  | Sun elevation | Sky (top → horizon) |
  | --- | --- |
  | above 30° | blue → pale blue |
  | 10° to 30° | blue → warm white |
  | 0° to 10° (golden hour) | soft blue → amber |
  | −4° to 0° | violet → orange-red |
  | −6° to −4° (civil twilight) | indigo → rose |
  | −12° to −6° (nautical) | deep indigo → dim blue |
  | below −12° | near black, stars on |

- **Optional weather:** if the network is up, Open-Meteo `cloud_cover` (one request an hour, about
  300 bytes) desaturates the colours toward grey on overcast days. With no network, it stays clear sky.
- **Gamma:** the LEDs aren't linear. Apply a gamma curve and a minimum level so dark scenes don't
  collapse into flicker or black. Calibrate on a real device.

## Screens

- **Front, sky:** the gradient across 16 rows, sun or moon dot at its real position (x = time of day
  between sunrise and sunset, y = elevation), stars at night.
- **Front, wake-up:** the same sky, but run from 30 minutes before the alarm through a whole sunrise,
  ending at full brightness at the alarm time. Brightness comes from `display/brightness`, starting at
  the lowest step.
- **Back, day:** sun elevation, sunset or sunrise time, golden hour countdown, the place name.
- **Back, wake-up armed:** `WAKE 07:00` large, with `SUNRISE STARTS 06:30`.

## Controls

| Control | Action |
| --- | --- |
| Wheel | Brightness (it's a lamp). |
| OK (short) | Time travel: the wheel scrubs through today, the sky follows, the back shows the time. OK again returns to now. |
| OK (long) | Arm or disarm the wake-up light. |
| Start | During a wake-up or the birdsong: stop it (snooze is out of scope). Otherwise: play a 20 s preview of the sunrise. |
| Back | Quit. |

The 20 s sunrise preview on Start is what a judge should see: the whole effect without waiting a night.

## Settings

- `location`: `geolocation`, default `auto`. See Location.
- `wake_time`: `time`, default `07:00`.
- `wake_length`: enum 15 / 30 / 45 min, default 30.
- `birdsong`: boolean, default on.
- `weather`: boolean, default on (clouds dull the sky).

## Location (decision needed)

Same problem as Weather Song: `auto` gives no coordinates. Plan: a fixed place if set, else a keyless
IP lookup (`get.geojs.io/v1/ip/geo.json`, 357 bytes), else a demo place labelled on the back. Once
found, store the coordinates in `localStorage`, so the app works offline after the first run.

## MVP scope

- Live sky, sun and moon, stars, time travel, brightness, the wake-up light with birdsong, the 20 s
  preview, clouds from Open-Meteo.

## Out of scope

- Controlling other lights (Hue, Home Assistant). That's later, and needs tokens.
- Snooze, several alarms, weekdays only.

## Spikes before building

1. **Time zone.** Sun position needs UTC. Check what `GET /api/time` returns (local time only, or
   with offset). If local only, take `utc_offset_seconds` from the Open-Meteo answer and store it.
2. **Overnight.** The app must stay open all night for the wake-up. Check that the bar doesn't sleep
   or switch away, and what happens if a BUSY session starts.
3. **Dark colours on the LEDs.** Can the front show a dim indigo without flicker? Tune the gamma and
   the minimum levels on a device. Photos of it are the catalog screenshots.
4. **Brightness steps.** How many steps does `display/brightness` have? A smooth 30-minute fade needs
   at least 20.

## Technical notes

- Redraw once a minute in normal mode (the sky changes slowly), every 2 s during a wake-up, and as fast
  as the bar allows during the preview and time travel.
- Birdsong: one bundled `.snd` loop, about 16 s (1.4 MB), public domain or CC0 (for example from
  xeno-canto, CC0 recordings only).
- Interpolate in OKLab, convert to sRGB, then apply the LED gamma. Never interpolate in RGB: sunsets
  go muddy brown.

## Build status

**Built.** The pure core (`src/core.ts`): the NOAA sun equations, sunrise/sunset/golden hour, the OKLab sky table and
the LED gamma floor with its minimum level. The pure day model (`src/day.ts`): settings, the place's clock, the sun's
dot, the moon's phase, time travel, and the wake-up light with the 20 s preview. `src/main.ts` draws the front as XPM2
column strips and the back as text; the wheel sets the lamp, OK scrubs the day, a long OK arms the wake-up, Start plays
the preview, Back quits. The place comes from the setting, else localStorage, else get.geojs.io, else a labelled demo
place; clouds from Open-Meteo, an hour at a time.

**Verified on mockbar.** 10 core tests (`node --test test/core.test.mjs`) pass, including sunrise and sunset at three
cities on three dates within 2 minutes of published times (api.sunrise-sunset.org, NOAA at the same -0.833 horizon:
London 21 Jun, New York 20 Mar, Sydney 8 Dec), solar noon, a polar summer day, the sky's key points, OKLab versus RGB
mixing, the 16 rows, the LED floor and the day's smoothness in brightness. `npm run build` passes. Screenshots: the live
sky at noon and in the golden hour, the start of the Start preview and the armed wake-up.

**Not built yet.** The moon's disc is drawn but not tested on a device. Birdsong plays `sounds/dawn.snd`, which is
not bundled yet, so the end of a wake-up is silent until a CC0 file is added. Icons (`tools/icons.mjs`), `LICENSE`,
`catalog.json` and this README are done; the catalog screenshots are taken on the emulator.

**Needs the emulator or a device.** That dark indigo holds without flicker at the lowest brightness. How many steps
`display/brightness` takes, and whether the 30-minute fade looks smooth. Whether the bar stays awake all night for a
wake-up, and what a BUSY session does to it. The real look of the sunset gradient on the panel (the mockbar font and
colours approximate the firmware). The birdsong's volume.

## Open questions

1. Is the bar bright enough to wake someone? If not, pitch it as a sunset wind-down light instead.
2. Is this Smart Home or Art? It's a light, so Smart Home, but a moderator may move it.
3. Name: "Dawn", "Skylight" or "Window Light".
