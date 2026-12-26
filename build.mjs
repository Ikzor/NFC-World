// Bundelt de browsercode en zet er het versienummer in, zodat te zien is welke versie online staat.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));

function commit() {
  // Cloudflare geeft de commit mee; lokaal vragen we het aan git
  if (process.env.WORKERS_CI_COMMIT_SHA) return process.env.WORKERS_CI_COMMIT_SHA.slice(0, 7);
  try {
    return execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "lokaal";
  }
}

await build({
  entryPoints: ["src/client/player.ts", "src/client/admin.ts"],
  bundle: true,
  minify: true,
  target: "es2022",
  outdir: "public/js",
  define: { __VERSION__: JSON.stringify(`${version} (${commit()})`) },
});
