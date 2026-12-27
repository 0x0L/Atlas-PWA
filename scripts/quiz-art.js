// Usage: node scripts/quiz-art.js <ne_10m_admin_0_countries.geojson>
import { readFileSync, writeFileSync } from "node:fs";
import data from "../src/data.json" with { type: "json" };

const [, , mapFile] = process.argv;
const { features } = JSON.parse(readFileSync(mapFile, "utf8"));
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

function silhouette(country) {
  const code = codes[country.id] ?? country.id;
  const { geometry } = features.find((f) => f.properties.ADM0_A3 === code);
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  // Wrap around the country's centre and frame the main territory as on the quiz map.
  const [left, top, right, bottom] = country.bounds;
  const centre = (left + right) / 2;
  const rings = polygons.flat().map((ring) =>
    ring.map(([lon, lat]) => [lon + 360 * Math.round((centre - lon) / 360), -lat])
  ).filter((ring) => !country.path || ring.some(([x, y]) =>
    x >= left - 0.6 && x <= right + 0.6 && y >= top - 0.6 && y <= bottom + 0.6
  ));
  let west = Infinity, north = Infinity, east = -Infinity, south = -Infinity;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      west = Math.min(west, x);
      north = Math.min(north, y);
      east = Math.max(east, x);
      south = Math.max(south, y);
    }
  }
  const ratio = Math.cos((north + south) * Math.PI / 360);
  const scale = 400 / Math.max((east - west) * ratio, south - north);
  const paths = rings.map((ring) => {
    const points = ring.map(([x, y]) => [
      Math.round(200 + (x - (west + east) / 2) * scale * ratio),
      Math.round(200 + (y - (north + south) / 2) * scale),
    ]);
    const outline = simplify(points);
    // Keep tiny islands visible in widely scattered archipelagos.
    if (outline.length < 3) return !country.path || rings.length < 100 ? 'M' + points[0] + 'h1v1h-1Z' : '';
    return 'M' + outline.join(' ') + 'Z';
  });
  const path = paths.join('');
  if (!path || path.includes('NaN')) throw new Error(country.id);
  return path;
}

const outlines = ['<svg xmlns="http://www.w3.org/2000/svg"><defs>'];
for (const country of data.countries) {
  outlines.push('<path id="' + country.id + '" d="' + silhouette(country) + '"/>');
}
outlines.push("</defs></svg>");
writeFileSync("public/silhouettes.svg", outlines.join("\n") + "\n");
