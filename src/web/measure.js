/**
 * Measuring in millimetres
 *
 * Elements are stored in printer dots (8 per mm). Everything here converts
 * between the two, or works out where something should go. No DOM access.
 */

export const DOTS_PER_MM = 8;
/** Items snap to every half millimetre */
export const GRID_DOTS = 4;

export const toDots = (mm) => Math.round(mm * DOTS_PER_MM);

/** Read a typed length: "7.5", "7,5" and "7.5 mm" all work. null if it isn't a number. */
export function parseMm(text) {
  const s = String(text).trim().replace(/\s*mm$/i, '').replace(',', '.');
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null;
}

/** One decimal is enough to tell neighbouring dots apart */
export function formatMm(mm, digits = 1) {
  return String(Number(mm.toFixed(digits)) || 0);
}

// ---------------------------------------------------------------------------
// Snapping
// ---------------------------------------------------------------------------

const span = (b, axis) => (axis === 'x' ? { start: b.x, size: b.width } : { start: b.y, size: b.height });

/** Lines worth snapping to along one axis, most useful first */
function snapLines(length, margin, others, axis) {
  const lines = [
    { edge: 'centre', pos: length / 2 },
    { edge: 'start', pos: margin },
    { edge: 'end', pos: length - margin },
    { edge: 'start', pos: 0 },
    { edge: 'end', pos: length },
  ];
  for (const other of others) {
    const { start, size } = span(other, axis);
    lines.push(
      { edge: 'start', pos: start }, { edge: 'start', pos: start + size },
      { edge: 'end', pos: start }, { edge: 'end', pos: start + size },
      { edge: 'centre', pos: start + size / 2 },
    );
  }
  return lines;
}

function snapAxis(bounds, axis, { area, margin, others, reach }) {
  const { start, size } = span(bounds, axis);
  const at = { start, centre: start + size / 2, end: start + size };
  const lines = snapLines(axis === 'x' ? area.width : area.height, margin, others, axis);

  let best = null;
  for (const line of lines) {
    const move = line.pos - at[line.edge];
    if (Math.abs(move) <= reach && (!best || Math.abs(move) < Math.abs(best.move) - 1e-6)) best = { move };
  }
  const target = best ? start + best.move : Math.round(start / GRID_DOTS) * GRID_DOTS;
  const move = Math.round(target) - start;
  const type = axis === 'x' ? 'v' : 'h';
  const guides = best
    ? lines.filter((l) => Math.abs(at[l.edge] + move - l.pos) <= 0.5).map((l) => ({ type, pos: l.pos }))
    : [];
  return { move, guides };
}

const uniqueGuides = (guides) =>
  guides.filter((g, i) => guides.findIndex((o) => o.type === g.type && Math.abs(o.pos - g.pos) < 1) === i);

/**
 * Snap something being dragged to the label's edges, margin and centre, then
 * to other items, and otherwise to the half-millimetre grid.
 * @param {{x,y,width,height}} bounds - where it would be without snapping
 * @param {{area, margin, others, reach}} context - all in dots
 * @returns {{dx, dy, guides}} how far to move it, and the lines it landed on
 */
export function snapMove(bounds, context) {
  const x = snapAxis(bounds, 'x', context);
  const y = snapAxis(bounds, 'y', context);
  return { dx: x.move, dy: y.move, guides: uniqueGuides([...x.guides, ...y.guides]) };
}

/** Snap one edge that is being dragged. Same rules as snapMove. */
export function snapEdge(pos, axis, { area, margin, others, reach }) {
  const lines = snapLines(axis === 'x' ? area.width : area.height, margin, others, axis);
  let best = null;
  for (const line of lines) {
    const distance = Math.abs(line.pos - pos);
    if (distance <= reach && (!best || distance < best.distance)) best = { distance, pos: line.pos };
  }
  if (!best) return { pos: Math.round(pos / GRID_DOTS) * GRID_DOTS, guides: [] };
  return { pos: Math.round(best.pos), guides: [{ type: axis === 'x' ? 'v' : 'h', pos: best.pos }] };
}

// ---------------------------------------------------------------------------
// Margin
// ---------------------------------------------------------------------------

/**
 * Which sides of the label something crosses
 * @returns {{outside: string[], crossing: string[]}} sides past the label
 *   edge, and sides past the margin line but still on the label
 */
export function edgeProblems(bounds, area, margin, round = false) {
  if (round) {
    const r = Math.min(area.width, area.height) / 2;
    const reach = Math.hypot(
      Math.max(Math.abs(bounds.x - area.width / 2), Math.abs(bounds.x + bounds.width - area.width / 2)),
      Math.max(Math.abs(bounds.y - area.height / 2), Math.abs(bounds.y + bounds.height - area.height / 2)),
    );
    return { outside: reach > r + 0.5 ? ['edge'] : [], crossing: reach > r - margin + 0.5 && reach <= r + 0.5 ? ['edge'] : [] };
  }
  const gaps = {
    left: bounds.x,
    top: bounds.y,
    right: area.width - bounds.x - bounds.width,
    bottom: area.height - bounds.y - bounds.height,
  };
  // Half a dot either way can't be seen or printed
  const sides = Object.keys(gaps);
  return {
    outside: sides.filter((s) => gaps[s] < -0.5),
    crossing: sides.filter((s) => gaps[s] >= -0.5 && gaps[s] < margin - 0.5),
  };
}

/** The rectangle new items should fit in */
export function safeArea(area, margin, round = false) {
  if (round) {
    const side = Math.max(8, Math.floor((Math.min(area.width, area.height) - 2 * margin) * Math.SQRT1_2));
    return { width: side, height: side };
  }
  return { width: Math.max(8, area.width - 2 * margin), height: Math.max(8, area.height - 2 * margin) };
}

/**
 * Rectangles that reach as far as the margin allows. A round label has many:
 * wide and low, square, narrow and high.
 */
export function largestAreas(area, margin, round = false) {
  if (!round) return [safeArea(area, margin)];
  const across = Math.max(8, Math.min(area.width, area.height) - 2 * margin);
  return Array.from({ length: 33 }, (_, i) => {
    const angle = ((5 + i * 2.5) * Math.PI) / 180;
    return { width: Math.floor(across * Math.cos(angle)), height: Math.floor(across * Math.sin(angle)) };
  });
}

// ---------------------------------------------------------------------------
// QR codes and barcodes only print sharply in whole multiples of their
// smallest square or bar
// ---------------------------------------------------------------------------

/**
 * @param {number} unit - code size when its smallest part is one dot
 * @param {number} size - space it has now
 * @param {number} max - largest size worth offering
 */
export function sharpSizes(unit, size, max) {
  const steps = Math.floor((size + 0.01) / unit);
  const printed = steps * unit; // 0 when even one dot per square doesn't fit
  const exact = steps >= 1 && Math.abs(size - printed) < 0.01;
  return {
    printed,
    exact,
    choices: [exact ? printed - unit : printed, printed + unit].filter((s) => s > 0 && s <= max),
  };
}

/** The sharp size closest to `size` */
export function nearestSharpSize(unit, size, max = Infinity) {
  const most = Math.max(1, Math.floor(max / unit));
  return unit * Math.max(1, Math.min(most, Math.round(size / unit)));
}

// ---------------------------------------------------------------------------
// Spacing
// ---------------------------------------------------------------------------

/** Space between neighbours along an axis, or null when it differs */
export function currentGap(boxes, axis) {
  const spans = boxes.map((b) => span(b, axis)).sort((a, b) => a.start - b.start);
  const gaps = spans.slice(1).map((s, i) => s.start - spans[i].start - spans[i].size);
  return gaps.length && gaps.every((g) => Math.abs(g - gaps[0]) < 0.5) ? gaps[0] : null;
}

/** How far to move each box so neighbours are exactly `gap` apart; the first stays put */
export function spaceOut(boxes, gap, axis) {
  const order = boxes.map((b, i) => ({ i, ...span(b, axis) })).sort((a, b) => a.start - b.start);
  const moves = boxes.map(() => 0);
  let next = order[0].start;
  for (const item of order) {
    moves[item.i] = next - item.start;
    next += item.size + gap;
  }
  return moves;
}

// ---------------------------------------------------------------------------
// Test label
// ---------------------------------------------------------------------------

/**
 * A ruler that fills a label, to hold a real one against
 * @returns {{ticks: Array<{x,y,width,height}>, numbers: Array<{x,y,text}>}} dots; numbers by their centre
 */
export function rulerMarks(area, round = false) {
  const ticks = [];
  const numbers = [];
  const LINE = 2;
  const along = (length, across, axis, base) => {
    for (let mm = 0; mm * DOTS_PER_MM <= length; mm++) {
      const long = Math.min(across, (mm % 10 === 0 ? 3 : mm % 5 === 0 ? 2 : 1) * DOTS_PER_MM);
      const pos = Math.max(0, Math.min(length - LINE, mm * DOTS_PER_MM - LINE / 2));
      ticks.push(axis === 'x'
        ? { x: pos, y: base, width: LINE, height: long }
        : { x: base, y: pos, width: long, height: LINE });
      const every = length > 160 ? 10 : 5;
      const at = mm * DOTS_PER_MM;
      if (mm > 0 && mm % every === 0 && at < length - 8) {
        const beside = base + 4.5 * DOTS_PER_MM;
        const number = axis === 'x' ? { x: at, y: beside, text: String(mm) } : { x: beside, y: at, text: String(mm) };
        // Near the corner both rulers have a number in the same place
        const covered = numbers.some((n) => Math.abs(n.x - number.x) < 18 && Math.abs(n.y - number.y) < 16);
        if (!covered) numbers.push(number);
      }
    }
  };
  if (round) {
    along(area.width, area.height, 'x', Math.round(area.height / 2));
  } else {
    along(area.width, area.height, 'x', 0);
    along(area.height, area.width, 'y', 0);
  }
  return { ticks, numbers };
}
