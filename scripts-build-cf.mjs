import { cpSync, mkdirSync, rmSync, readdirSync } from "node:fs";
// Copies the public site files into dist/ for the Cloudflare Worker (Netlify published the repo root).
const SKIP = new Set(["node_modules", "dist", "netlify", "worker", "scripts", "package.json", "package-lock.json", "netlify.toml", "wrangler.jsonc", "README.md", "scripts-build-cf.mjs", "Sherri_Haskell_SEO_Improvements_Report.pdf"]);
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
for (const f of readdirSync(".")) {
  if (SKIP.has(f) || f.startsWith(".")) continue;
  cpSync(f, `dist/${f}`, { recursive: true });
}
console.log("copied site files to dist/");
