/**
 * Label orientation
 *
 * A label size holds the dimensions as they are shown on screen. When `turned`
 * is set, the label is shown a quarter turn from how it sits on the roll, and
 * the renderer turns the print back.
 */

/** The size as it sits on the roll */
export function sizeOnRoll(size) {
  return size.turned ? { ...size, width: size.height, height: size.width } : size;
}

/** Key of the matching preset, e.g. "12x40" or "20mm Round" */
export function labelSizeKey(size) {
  if (size.round) return `${size.width}mm Round`;
  const { width, height } = sizeOnRoll(size);
  return `${width}x${height}`;
}

/** Round and square labels look the same either way */
export function canTurn(size) {
  return !size.round && size.width !== size.height;
}

export function turnSize(size) {
  const { turned, ...rest } = size;
  const next = { ...rest, width: size.height, height: size.width };
  return turned ? next : { ...next, turned: true };
}

/** Labels at least twice as long as they are wide are easier to design lying down */
export function liesDownByDefault(size) {
  return canTurn(size) && size.height >= size.width * 2;
}

const isSideways = (el) => Math.round((el.rotation || 0) / 90) % 2 !== 0;

/** Bounding box of a set of elements, allowing for quarter turns */
function boundsOf(elements) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const el of elements) {
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    const [w, h] = isSideways(el) ? [el.height, el.width] : [el.width, el.height];
    x1 = Math.min(x1, cx - w / 2);
    x2 = Math.max(x2, cx + w / 2);
    y1 = Math.min(y1, cy - h / 2);
    y2 = Math.max(y2, cy + h / 2);
  }
  return { cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, width: x2 - x1, height: y2 - y1 };
}

/** Keep a span of `size` centred on `centre` inside 0…`max` */
const keepInside = (centre, size, max) =>
  Math.max(size / 2, Math.min(max - size / 2, centre));

function overlapArea(boxes) {
  let total = 0;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const w = (a.width + b.width) / 2 - Math.abs(a.cx - b.cx);
      const h = (a.height + b.height) / 2 - Math.abs(a.cy - b.cy);
      if (w > 0 && h > 0) total += w * h;
    }
  }
  return total;
}

/**
 * Re-lay elements for a label whose width and height were swapped. Everything
 * stays upright; items (or groups) that no longer fit are shrunk.
 * @param {Array} elements
 * @param {{width: number, height: number}} to - new label size in dots
 * @returns {Array} new elements, in the same order
 */
export function turnLayout(elements, to) {
  const from = { width: to.height, height: to.width };
  const units = new Map();
  for (const el of elements) {
    const key = el.groupId ? `g:${el.groupId}` : `e:${el.id}`;
    if (!units.has(key)) units.set(key, []);
    units.get(key).push(el);
  }

  const parts = [...units.values()].map((members) => {
    const box = boundsOf(members);
    const freeShape = members.length === 1 && members[0].type === 'shape' && !isSideways(members[0]);
    const scale = freeShape ? 1 : Math.min(1, to.width / box.width, to.height / box.height);
    const width = Math.min(box.width * scale, to.width);
    const height = Math.min(box.height * scale, to.height);
    return { members, box, freeShape, scale, width, height };
  });

  const place = (centreOf) => parts.map((p) => {
    const c = centreOf(p.box);
    return {
      width: p.width,
      height: p.height,
      cx: keepInside(c.x, p.width, to.width),
      cy: keepInside(c.y, p.height, to.height),
    };
  });
  // Either keep the relative positions, or let a row become a column (and the
  // other way round): whichever makes items overlap least
  const sameSpot = place((b) => ({ x: (b.cx / from.width) * to.width, y: (b.cy / from.height) * to.height }));
  const rowToColumn = place((b) => ({ x: b.cy, y: b.cx }));
  const placed = overlapArea(rowToColumn) < overlapArea(sameSpot) ? rowToColumn : sameSpot;

  const moved = new Map();
  parts.forEach(({ members, box, freeShape, scale }, i) => {
    const at = placed[i];
    for (const el of members) {
      const next = { ...el };
      next.width = freeShape ? at.width : el.width * scale;
      next.height = freeShape ? at.height : el.height * scale;
      if (scale < 1 && el.fontSize) next.fontSize = Math.max(6, Math.floor(el.fontSize * scale));
      next.x = at.cx + (el.x + el.width / 2 - box.cx) * scale - next.width / 2;
      next.y = at.cy + (el.y + el.height / 2 - box.cy) * scale - next.height / 2;
      moved.set(el, next);
    }
  });
  return elements.map((el) => moved.get(el));
}
