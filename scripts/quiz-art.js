// Usage: node scripts/quiz-art.js <ne_10m_admin_0_countries.geojson>
import { readFileSync, writeFileSync } from "node:fs";
import data from "../src/data.json" with { type: "json" };
import { edgeKey, ringsOf, sharedBorders } from "./boundaries.js";

const [, , mapFile] = process.argv;
const { features } = JSON.parse(readFileSync(mapFile, "utf8"));
const borders = sharedBorders(features);
const codes = { PSE: "PSX", SSD: "SDS", XKX: "KOS" };

// Douglas-Peucker simplification in display coordinates, with a one-unit tolerance.
function simplify(points) {
  const [x, y] = points[0];
  const [u, v] = points.at(-1);
  const dx = u - x, dy = v - y;
  const length = dx * dx + dy * dy || 1;
  let max = 1, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i][0] - x, b = points[i][1] - y;
    const t = Math.max(0, Math.min(1, (a * dx + b * dy) / length));
    const distance = (a - t * dx) ** 2 + (b - t * dy) ** 2;
    if (distance > max) {
      max = distance;
      index = i;
    }
  }
  if (!index) return [points[0]];
  return simplify(points.slice(0, index + 1)).concat(simplify(points.slice(index)));
}

// Split before simplifying so every transition between a coast and a border
// stays at the same vertex in the fill and both strokes.
function traceRing(ring, points) {
  const runs = [];
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i];
    const key = edgeKey(a, b);
    if (!key) continue;
    // The clipping seam at the date line is neither coast nor border.
    const kind = Math.abs(a[0]) === 180 && a[0] === b[0] ? "seam"
      : borders.has(key) ? "land" : "coast";
    if (runs.at(-1)?.kind !== kind) runs.push({ kind, points: [points[i - 1]] });
    runs.at(-1).points.push(points[i]);
  }
  for (const run of runs) {
    const last = run.points.at(-1);
    run.points = simplify(run.points);
    run.points.push(last);
  }
  return runs;
}

function silhouette(country) {
  const code = codes[country.id] ?? country.id;
  const { geometry } = features.find((f) => f.properties.ADM0_A3 === code);
  // Wrap around the country's centre and frame the main territory as on the quiz map.
  const [left, top, right, bottom] = country.bounds;
  const centre = (left + right) / 2;
  const rings = ringsOf(geometry).map((ring) => ({
    ring,
    wrapped: ring.map(([lon, lat]) => [lon + 360 * Math.round((centre - lon) / 360), -lat]),
  })).filter(({ wrapped }) => !country.path || wrapped.some(([x, y]) =>
    x >= left - 0.6 && x <= right + 0.6 && y >= top - 0.6 && y <= bottom + 0.6
  ));
  let west = Infinity, north = Infinity, east = -Infinity, south = -Infinity;
  for (const { wrapped } of rings) {
    for (const [x, y] of wrapped) {
      west = Math.min(west, x);
      north = Math.min(north, y);
      east = Math.max(east, x);
      south = Math.max(south, y);
    }
  }
  const ratio = Math.cos((north + south) * Math.PI / 360);
  const scale = 400 / Math.max((east - west) * ratio, south - north);
  const strokes = { coast: [], land: [] };
  const paths = rings.map(({ ring, wrapped }) => {
    const points = wrapped.map(([x, y]) => [
      Math.round(200 + (x - (west + east) / 2) * scale * ratio),
      Math.round(200 + (y - (north + south) / 2) * scale),
    ]);
    const runs = traceRing(ring, points);
    const outline = runs.flatMap((run) => run.points.slice(0, -1));
    // Keep tiny islands visible in widely scattered archipelagos.
    const path = outline.length >= 3 ? 'M' + outline.join(' ') + 'Z'
      : !country.path || rings.length < 100 ? 'M' + points[0] + 'h1v1h-1Z' : '';
    if (!path) return '';
    for (const run of runs) {
      if (run.kind === "seam") continue;
      strokes[run.kind].push(runs.length === 1 ? path : 'M' + run.points.join(' '));
    }
    return path;
  });
  const path = paths.join('');
  if (!path || path.includes('NaN')) throw new Error(country.id);
  const artwork = [];
  let needsFill = true;
  for (const [kind, segments] of Object.entries(strokes)) {
    if (!segments.length) continue;
    const d = segments.join("");
    const style = kind === "land"
      ? 'stroke="var(--land-border, #ffae33)" stroke-dasharray="12 7"'
      : 'stroke="var(--coast, #00aabb)"';
    // Islands and landlocked countries can share one path for fill and stroke.
    if (d === path) needsFill = false;
    artwork.push(`<path data-edge="${kind}" d="${d}"${d === path ? "" : ' fill="none"'} ${style}/>`);
  }
  if (!artwork.length) throw new Error("Missing outline for " + country.id);
  if (needsFill) artwork.unshift(`<path d="${path}" stroke="none"/>`);
  return `<g id="${country.id}" stroke-width="5.5" stroke-linejoin="round">${artwork.join("")}</g>`;
}

const outlines = ['<svg xmlns="http://www.w3.org/2000/svg"><defs>'];
for (const country of data.countries) {
  outlines.push(silhouette(country));
}
outlines.push("</defs></svg>");
writeFileSync("public/silhouettes.svg", outlines.join("\n") + "\n");
