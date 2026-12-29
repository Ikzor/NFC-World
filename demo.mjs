// Maakt één los html-bestand met beheer en een telefoon, om uit te proberen zonder server: node demo.mjs <bestand> <lijnen.json>
import { readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const { outputFiles } = await build({
  entryPoints: ["src/client/demo.ts"], bundle: true, minify: true, format: "esm", target: "es2022", write: false, outdir: "x", charset: "utf8",
  define: { __STORY__: process.argv[3] ? readFileSync(process.argv[3], "utf8") : "null", __VERSION__: JSON.stringify(`${version}, proefversie`) },
});
const css = `${readFileSync("public/style.css", "utf8")}\n.phone-title a, .link, #app .card-row details .buttons button:first-child { display: none; }\n.line-list > button.small-button { display: none; }`;
writeFileSync(process.argv[2] ?? "demo.html", `<!DOCTYPE html>
<html lang="nl">
<head>
<meta charset="utf-8">
<title>Proefversie beheer</title>
<meta name="claude:search" content="Proefversie van het beheer van een spionnenspel met NFC-kaartjes. Links klik je op kaartjes om ze te scannen, in het midden staat de telefoon van een speler, rechts wie er meedoen. Ook met een editor voor opdrachtenlijnen. Donkergroen met geel. Speeltest, simulator, spelleider.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${css}</style>
</head>
<body>
<main id="app"></main>
<footer id="version"></footer>
<dialog id="writer"></dialog>
<script type="module">${outputFiles[0].text.replaceAll("</script", "<\\/script")}</script>
</body>
</html>
`);
