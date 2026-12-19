// Marks a followed riven plan puts on the stats of a rolled card. The overlay and
// the planner tab's legend draw the same shapes, in the text colour around them.

const SVG_NS = "http://www.w3.org/2000/svg";
const LOCK_BODY = "M3.5 7h9a1 1 0 0 1 1 1v5.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z";

/**
 * @typedef {"wanted" | "toLock" | "locked" | "splice"} PlanMark
 * @typedef {{ d: string; fill: boolean }} IconPath
 */

/** @type {Record<PlanMark, IconPath[]>} 16x16 paths, filled or stroked. */
export const PLAN_ICONS = {
  wanted: [
    { d: "M8 1.3l2 4.2 4.6.6-3.3 3.2.8 4.6L8 11.7l-4.1 2.2.8-4.6L1.4 6.1 6 5.5z", fill: true },
  ],
  // An open shackle: lock this stat now.
  toLock: [
    { d: "M5 7V5a3 3 0 0 1 5.8-1.1", fill: false },
    { d: LOCK_BODY, fill: true },
  ],
  locked: [
    { d: "M5 7V5a3 3 0 0 1 6 0v2", fill: false },
    { d: LOCK_BODY, fill: true },
  ],
  splice: [
    {
      d: "M6.6 9.4l2.8-2.8M5.4 7.5L4 8.9a2.4 2.4 0 0 0 3.4 3.4l1.4-1.4M10.6 8.5L12 7.1a2.4 2.4 0 0 0-3.4-3.4L7.2 5.1",
      fill: false,
    },
  ],
};

/**
 * An inline SVG for one mark, coloured by the text colour around it.
 * @param {PlanMark} kind
 * @returns {SVGSVGElement}
 */
export function planIconElement(kind) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  for (const part of PLAN_ICONS[kind]) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", part.d);
    path.setAttribute("fill", part.fill ? "currentColor" : "none");
    if (!part.fill) {
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", "1.6");
      path.setAttribute("stroke-linecap", "round");
    }
    svg.appendChild(path);
  }
  return svg;
}
