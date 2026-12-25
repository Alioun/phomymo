/**
 * Millimetre rulers along the top and left of the canvas area
 */

import { DOTS_PER_MM } from './measure.js?v=2';

const THICKNESS = 20;
const MIN_LABEL_GAP = 30; // px between numbers

/** Smallest round step whose numbers don't run into each other */
const numberStep = (pxPerMm) => [1, 2, 5, 10, 20, 50, 100].find((s) => s * pxPerMm >= MIN_LABEL_GAP) || 200;

function prepare(canvas) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ratio = window.devicePixelRatio || 1;
  const w = Math.round(width * ratio);
  const h = Math.round(height * ratio);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {'x'|'y'} axis
 * @param {{origin: number, zoom: number, length: number, selected: ?{start: number, end: number}}} view
 *   origin is the label edge in px from the start of the ruler; the rest is in dots
 */
function drawRuler(canvas, axis, { origin, zoom, length, selected }) {
  const { ctx, width, height } = prepare(canvas);
  const along = axis === 'x' ? width : height;
  if (!along) return;
  const css = getComputedStyle(canvas);
  const px = (dots) => origin + dots * zoom;
  const bar = (from, to, colour) => {
    ctx.fillStyle = colour;
    if (axis === 'x') ctx.fillRect(from, 0, to - from, THICKNESS);
    else ctx.fillRect(0, from, THICKNESS, to - from);
  };

  bar(px(0), px(length), css.getPropertyValue('--ruler-label'));
  if (selected) bar(px(selected.start), px(selected.end), css.getPropertyValue('--ruler-selection'));

  const pxPerMm = DOTS_PER_MM * zoom;
  const numbered = numberStep(pxPerMm);
  const step = pxPerMm >= 14 ? 0.5 : pxPerMm >= 4 ? 1 : 5;
  ctx.fillStyle = css.color;
  ctx.font = '10px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'top';

  const lengthMm = length / DOTS_PER_MM;
  for (let i = 0; i * step <= lengthMm + 1e-6; i++) {
    const mm = i * step;
    const at = Math.round(origin + mm * pxPerMm) + 0.5;
    if (at < 0 || at > along) continue;
    const isNumbered = mm % numbered === 0;
    const long = isNumbered ? 9 : mm % 1 === 0 ? 5 : 3;
    if (axis === 'x') ctx.fillRect(at - 0.5, THICKNESS - long, 1, long);
    else ctx.fillRect(THICKNESS - long, at - 0.5, long, 1);
    if (!isNumbered) continue;
    if (axis === 'x') {
      ctx.fillText(String(mm), at + 3, 2);
    } else {
      ctx.save();
      ctx.translate(2, at - 3);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(String(mm), 0, 0);
      ctx.restore();
    }
  }
}

/**
 * Draw both rulers so they line up with the label on screen
 * @param {{x: HTMLCanvasElement, y: HTMLCanvasElement}} rulers
 * @param {{left: number, top: number, zoom: number, width: number, height: number, selected: ?{x,y,width,height}}} label
 *   left/top are the label's corner in viewport px; sizes are in dots
 */
export function drawRulers(rulers, { left, top, zoom, width, height, selected }) {
  const xBox = rulers.x.getBoundingClientRect();
  const yBox = rulers.y.getBoundingClientRect();
  drawRuler(rulers.x, 'x', {
    origin: left - xBox.left, zoom, length: width,
    selected: selected && { start: selected.x, end: selected.x + selected.width },
  });
  drawRuler(rulers.y, 'y', {
    origin: top - yBox.top, zoom, length: height,
    selected: selected && { start: selected.y, end: selected.y + selected.height },
  });
}
