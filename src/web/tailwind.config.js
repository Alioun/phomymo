/**
 * Tailwind (Play CDN) config.
 *
 * The palette resolves to CSS variables defined in palette.css, so every
 * existing `bg-white` / `text-gray-700` / `border-blue-200` class follows the
 * light/dark theme without touching the thousands of utility classes in the
 * markup and in app.js template strings.
 */
(function () {
  const SHADES = {
    gray: [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950],
    blue: [50, 100, 200, 300, 400, 500, 600, 700, 800, 900],
    purple: [50, 100, 200, 300, 400, 500, 600, 700, 800, 900],
    red: [50, 100, 200, 300, 400, 500, 600, 700, 800, 900],
    green: [50, 100, 200, 300, 400, 500, 600, 700, 800, 900],
    amber: [50, 100, 200, 300, 400, 500, 600, 700, 800, 900],
  };
  const colors = { white: 'rgb(var(--c-white) / <alpha-value>)' };
  for (const [hue, shades] of Object.entries(SHADES)) {
    colors[hue] = {};
    for (const k of shades) colors[hue][k] = `rgb(var(--c-${hue}-${k}) / <alpha-value>)`;
  }
  // Hues without their own tokens borrow the nearest themed ramp, so stray
  // pink/indigo/orange/yellow/slate utilities still follow dark mode.
  colors.pink = colors.red;
  colors.indigo = colors.blue;
  colors.orange = colors.amber;
  colors.yellow = colors.amber;
  colors.slate = colors.gray;
  // Unthemed literals for places that must stay paper-white / ink-black
  // (label swatches, print previews).
  colors.paper = '#ffffff';
  colors.ink = '#000000';

  window.tailwind = window.tailwind || {};
  tailwind.config = {
    darkMode: 'class',
    theme: {
      extend: {
        colors,
        fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
      },
    },
  };
})();
