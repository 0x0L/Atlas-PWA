// Usage: node scripts/import-flags.js <extracted Flagpedia SVG directory>
// Keep complete vector artwork. A viewBox lets fixed-size originals scale in the quiz.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import data from "../src/data.json" with { type: "json" };

const directory = process.argv[2];
// These three flags use the Wikimedia Commons files documented in the README.
const custom = new Set(["MEX", "PER", "VEN"]);
for (const { id, iso2 } of data.countries) {
  if (custom.has(id)) continue;
  const source = join(directory, iso2.toLowerCase() + ".svg");
  const svg = readFileSync(source, "utf8").trim().replace(/^<svg\b[^>]*>/, (root) => {
    if (root.includes("viewBox=")) return root;
    const width = root.match(/\bwidth="([\d.]+)"/)?.[1];
    const height = root.match(/\bheight="([\d.]+)"/)?.[1];
    if (!width || !height) throw new Error("Missing dimensions in " + source);
    return root.slice(0, -1) + ` viewBox="0 0 ${width} ${height}">`;
  });
  writeFileSync(join("public", "flags", id + ".svg"), svg + "\n");
}
