import { defineConfig } from "vite";
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

export default defineConfig({
  base: "./",
  define: {
    "import.meta.env.VITE_BUILD_ID": JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) || "local"),
  },
  server: { port: 5500, strictPort: true },
  plugins: [
    {
      name: "atlas-offline-shell",
      apply: "build",
      async writeBundle({ dir }) {
        const root = resolve(dir);
        const entries = await readdir(root, {
          recursive: true,
          withFileTypes: true,
        });
        const files = entries
          .filter(
            (item) =>
              item.isFile() && ![".nojekyll", "sw.js"].includes(item.name),
          )
          .map((item) =>
            join(item.parentPath, item.name)
              .slice(root.length + 1)
              .replaceAll("\\", "/"),
          )
          .sort();
        const template = await readFile(
          new URL("./scripts/service-worker.template.js", import.meta.url),
          "utf8",
        );
        const hash = createHash("sha256").update(template);
        for (const file of files)
          hash.update(file).update(await readFile(join(root, file)));
        const worker = template
          .replace("__REVISION__", hash.digest("hex").slice(0, 16))
          .replace("__PRECACHE__", JSON.stringify(files));
        await writeFile(join(root, "sw.js"), worker);
      },
    },
  ],
});
