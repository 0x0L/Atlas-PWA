// Usage: node scripts/map-labels.js <ne_10m_admin_0_countries.geojson>
import { readFileSync, writeFileSync } from "node:fs";
import data from "../src/data.json" with { type: "json" };
import { sharedBorders } from "./boundaries.js";

const { features } = JSON.parse(readFileSync(process.argv[2], "utf8"));
const codes = { PSX: "PSE", SDS: "SSD", KOS: "XKX", SOL: "SOM" };
const labels = Object.fromEntries(data.countries.map(({ id }) => [id, { borders: {} }]));
const point = ([x, y]) => [+x.toFixed(3), +(-y).toFixed(3)];

for (const { properties } of features) {
  const code = properties.ADM0_A3;
  const id = codes[code] || code;
  if (!labels[id]) continue;
  if (code !== "SOL") labels[id].at = point([properties.LABEL_X, properties.LABEL_Y]);
}
sharedBorders(features, (a, b, coords) => {
  const id = codes[a] || a, other = codes[b] || b;
  if (id === other || !labels[id] || !labels[other]) return;
  const border = labels[id].borders[other] ??= [];
  labels[other].borders[id] = border;
  border.push(point(coords));
});

// Keep a point on the border for use when the neighbour's centre is off screen.
for (const { at, borders } of Object.values(labels)) {
  if (!at) throw new Error("Missing country label");
  for (const [id, points] of Object.entries(borders))
    borders[id] = points[Math.floor(points.length / 2)];
}
// Natural Earth collapses the short Kazungula border to a single vertex.
// https://bigthink.com/strange-maps/kazungula-bridge/
labels.BWA.borders.ZMB = labels.ZMB.borders.BWA = [25.26, 17.79];

writeFileSync("src/map-labels.json", "{\n" + Object.entries(labels)
  .map(([id, label]) => '  "' + id + '": ' + JSON.stringify(label)).join(",\n") + "\n}\n");
