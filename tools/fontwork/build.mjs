import fs from "node:fs";
import path from "node:path";
import subsetFont from "subset-font";

const root = path.resolve(import.meta.dirname, "../..");
const pkg = path.join(import.meta.dirname, "package");
const outDir = path.join(root, "assets", "brand");
fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) if (f.startsWith("wenkai-")) fs.unlinkSync(path.join(outDir, f));

const faces = [];
const emit = (file, buf, family, style, weight, range) => {
  fs.writeFileSync(path.join(outDir, file), buf);
  faces.push(
    `@font-face {\n  font-family: "${family}";\n  font-style: ${style};\n  font-weight: ${weight};\n  font-display: swap;\n  src: url("assets/brand/${file}") format("woff2");\n  unicode-range: ${range};\n}`
  );
  console.log(file, buf.length);
};
const rangeOf = (text) =>
  [...new Set([...text].map((c) => "U+" + c.codePointAt(0).toString(16).toUpperCase()))].join(", ");

const wkText = "浮词雨声海洋檐外连雨远岸潮息开始";
const cps = [...new Set([...wkText].map((c) => c.codePointAt(0)))];
const css = fs.readFileSync(path.join(pkg, "lxgwwenkai-regular.css"), "utf8");
for (const block of css.split("@font-face").slice(1)) {
  const url = (block.match(/url\(([^)]+)\)/) || [])[1];
  const ur = (block.match(/unicode-range:\s*([^;}]+)/) || [])[1];
  if (!url || !ur) continue;
  const ranges = ur.split(",").map((s) => s.trim().replace(/^U\+/i, ""));
  const hit = cps.filter((cp) =>
    ranges.some((r) => {
      const [a, b] = r.split("-").map((x) => parseInt(x, 16));
      return cp >= a && cp <= (b || a);
    })
  );
  if (!hit.length) continue;
  const src = fs.readFileSync(path.join(pkg, url.replace(/['"]/g, "").replace("./", "")));
  const sub = await subsetFont(src, hit.map((c) => String.fromCodePoint(c)).join(""), { targetFormat: "woff2" });
  const n = url.match(/subset-(\d+)/)[1];
  emit(`wenkai-${n}.woff2`, sub, "Fuci WenKai", "normal", 400, rangeOf(hit.map((c) => String.fromCodePoint(c)).join("")));
}

const cgText = "sleep well.";
const cgSrc = fs.readFileSync(path.join(import.meta.dirname, "cormorant/package/files/cormorant-garamond-latin-500-italic.woff2"));
const cgSub = await subsetFont(cgSrc, cgText, { targetFormat: "woff2" });
emit("cormorant-italic.woff2", cgSub, "Cormorant Garamond", "italic", 500, rangeOf(cgText));

fs.writeFileSync(path.join(import.meta.dirname, "faces.css"), faces.join("\n") + "\n");
console.log("faces:", faces.length);