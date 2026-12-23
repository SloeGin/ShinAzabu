// Small stroked icons (16 px, drawn in the button's text colour) for the drawers' headers.

const NS = "http://www.w3.org/2000/svg";
function icon(paths) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16"); svg.setAttribute("width", "16"); svg.setAttribute("height", "16"); svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d); p.setAttribute("fill", "none"); p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "1.6"); p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round");
    svg.append(p);
  }
  return svg;
}
/** A terminal: a window with a ">_" prompt (switch a chat to its terminal). */
export const terminalIcon = () => icon(["M2.5 3.5h11a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z", "M4.5 6.5 6.5 8l-2 1.5", "M8 10h3"]);
/** A speech bubble (switch a terminal back to its chat). */
export const chatIcon = () => icon(["M3 3h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-3 2.5V11H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"]);
/** Two arrows going round (turn a mod's panel over to its next face). */
export const turnIcon = () => icon(["M2.8 7A5.2 5.2 0 0 1 12.4 4.6", "M12.8 2v2.8H10", "M13.2 9a5.2 5.2 0 0 1-9.6 2.4", "M3.2 14v-2.8H6"]);
