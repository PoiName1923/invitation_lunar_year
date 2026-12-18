import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";

const output = new URL("./dist/", import.meta.url);
await mkdir(output, { recursive: true });
const allowed = new Set(["index.html", "_routes.json"]);
if ((await readdir(output)).some(file => !allowed.has(file))) {
  throw new Error("Review unexpected files in dist/ before deploying.");
}
const source = await readFile(new URL("./index.html", import.meta.url), "utf8");
const html = source.replace("<body>", '<body data-attendance-updates="poll">');
if (source === html) throw new Error("Could not configure Pages build.");
await writeFile(new URL("./index.html", output), html, "utf8");
await writeFile(new URL("./_routes.json", output), JSON.stringify({
  version: 1, include: ["/api/*"], exclude: []
}), "utf8");
console.log("Pages build ready in dist/");
