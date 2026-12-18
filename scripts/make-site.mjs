#!/usr/bin/env node
// Assembles the offline site from the packaged MakeCode editor, the built
// robot simulator (botsim) and the shell page in ./shell.
//
//   node scripts/make-site.mjs --editor <packaged editor dir> --botsim <botsim build dir> \
//        --licenses <dir of licence texts> --out dist/site --base /botworks_crew
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const args = Object.fromEntries(process.argv.slice(2).join(" ").split("--").filter(Boolean).map(s => {
    const [k, ...v] = s.trim().split(" ");
    return [k, v.join(" ")];
}));
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const editorDir = path.resolve(args.editor);
const botsimDir = path.resolve(args.botsim);
const outDir = path.resolve(args.out || "dist/site");
const base = "/" + (args.base || "/botworks_crew").replace(/^\/+|\/+$/g, "");
const upstream = JSON.parse(fs.readFileSync(path.join(repoRoot, "upstream.json"), "utf8"));

// Parts of the stock editor the game never opens. The docs folder alone is
// about 190 MB of tutorials and reference pages for makecode.microbit.org.
const PRUNE = [
    "docs.html", "docfiles",
    "kiosk", "kiosk.html", "multiplayer", "multiplayer.html", "skillmap", "skillmap.html",
    "teachertool", "teachertool.html", "tutorialtool", "tutorialtool.html",
    "authcode", "authcode.html", "oauth-redirect.html", "rendertest.html", "runnertest.html",
    "release.manifest", "sim.manifest", "serviceworker.js", "simulatorserviceworker.js"
];

// From docs/ keep only the pictures the Download dialog shows.
const KEEP_DOCS = ["docs/static/download", "docs/static/icons"];
const keepDoc = rel => KEEP_DOCS.some(k => rel === k || rel.startsWith(k + "/") || k.startsWith(rel + "/"));

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// 1. Editor
fs.cpSync(editorDir, path.join(outDir, "editor"), {
    recursive: true,
    filter: src => {
        const rel = path.relative(editorDir, src).split(path.sep).join("/");
        if (rel === "docs" || rel.startsWith("docs/")) return keepDoc(rel);
        return !PRUNE.some(p => rel === p || rel.startsWith(p + "/"))
            && !/^(rtl)?react-common-(authcode|multiplayer|skillmap)\.css$/.test(rel);
    }
});

// 2. Robot simulator, next to the editor so both share one origin.
fs.cpSync(botsimDir, path.join(outDir, "editor", "botsim"), {
    recursive: true,
    filter: src => !/(robots\.txt|asset-manifest\.json|\.map)$/.test(src)
});

// 3. Point MakeCode's "robot" message simulator at that copy. MakeCode needs
//    an absolute URL and the origin is only known in the browser.
const targetJs = path.join(outDir, "editor", "target.js");
fs.appendFileSync(targetJs, `
;(function () {
    try {
        var sim = pxtTargetBundle.simulator.messageSimulators.robot;
        sim.url = new URL("${base}/editor/botsim/index.html?parentOrigin=$PARENT_ORIGIN$", self.location.href).href;
        // The help menu only links to online docs. (An empty list renders a stray "0".)
        delete pxtTargetBundle.appTheme.docMenu;
    } catch (e) { console.error("botsim url patch failed", e); }
})();
`);

// 4. Licence texts of the open-source projects this build contains.
if (args.licenses) fs.cpSync(path.resolve(args.licenses), path.join(outDir, "licenses"), { recursive: true });

// 5. Shell page, manifest, icons, service worker.
const walk = (dir, rel = "") => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name), rel + e.name + "/") : [rel + e.name]);

const shellDir = path.join(repoRoot, "shell");
const textExt = /\.(html|js|json|webmanifest|css|svg|txt)$/;
const copyShell = vars => {
    for (const rel of walk(shellDir)) {
        const out = path.join(outDir, rel);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        if (textExt.test(rel)) {
            let text = fs.readFileSync(path.join(shellDir, rel), "utf8");
            for (const [k, v] of Object.entries(vars)) text = text.split(`@${k}@`).join(v);
            fs.writeFileSync(out, text);
        } else fs.copyFileSync(path.join(shellDir, rel), out);
    }
};
const versions = `MakeCode micro:bit ${upstream["pxt-microbit"].tag}, microbit-robot ${upstream["microbit-robot"].tag}`;
copyShell({ BASE: base, BUILD_ID: "pending", VERSIONS: versions });

// 6. Precache list: every file, so the installed app works with no network.
const hash = crypto.createHash("sha256");
const files = walk(outDir).filter(f => f !== "sw.js" && f !== "precache-manifest.json").sort();
let bytes = 0;
for (const f of files) {
    const data = fs.readFileSync(path.join(outDir, f));
    bytes += data.length;
    hash.update(f).update(data);
}
const buildId = hash.digest("hex").slice(0, 12);
copyShell({ BASE: base, BUILD_ID: buildId, VERSIONS: versions });
fs.writeFileSync(path.join(outDir, "precache-manifest.json"), JSON.stringify({ buildId, bytes, files }));
fs.writeFileSync(path.join(outDir, "build-info.json"), JSON.stringify({ buildId, base, bytes, fileCount: files.length, upstream }, null, 2));
// GitHub Pages: serve files as they are (no Jekyll processing).
fs.writeFileSync(path.join(outDir, ".nojekyll"), "");

console.log(`site: ${outDir}`);
console.log(`  base path ${base}, build ${buildId}, ${files.length} files, ${(bytes / 1048576).toFixed(1)} MB`);
