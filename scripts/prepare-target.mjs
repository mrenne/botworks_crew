#!/usr/bin/env node
// Patches a pxt-microbit source checkout so the robot extension and its
// simulator are part of the target itself and need no network at run time.
//
//   node scripts/prepare-target.mjs <pxt-microbit dir> <microbit-robot dir> <pxt-ws2812b dir>
//
// Environment:
//   ROBOT_NATIVE_STORAGE=1  keep the extension's C++ file (storage.cpp). The
//                           build then needs a natively compiled runtime for
//                           robot programs (MakeCode cloud or Docker).
//                           Default 0: see docs/phase-1-findings.md.
import fs from "node:fs";
import path from "node:path";

const [targetDir, robotDir, ws2812bDir] = process.argv.slice(2).map(p => path.resolve(p));
if (!targetDir || !robotDir || !ws2812bDir) {
    console.error("usage: prepare-target.mjs <pxt-microbit dir> <microbit-robot dir> <pxt-ws2812b dir>");
    process.exit(1);
}
const keepNativeStorage = process.env.ROBOT_NATIVE_STORAGE === "1";

const readJson = f => JSON.parse(fs.readFileSync(f, "utf8"));
const writeJson = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 4) + "\n");

// Bundled extensions must say which target version they were written for.
// Without it MakeCode treats them as pre-2019 projects and tries to "upgrade"
// them by adding packages, which breaks the target build.
const targetVersions = { target: readJson(path.join(targetDir, "package.json")).version, targetId: "microbit" };

/** Copy an extension into libs/<name>, keeping only the files its pxt.json lists. */
function bundleExtension(srcDir, name, patchConfig, patchFile) {
    const cfg = readJson(path.join(srcDir, "pxt.json"));
    const dest = path.join(targetDir, "libs", name);
    fs.rmSync(dest, { recursive: true, force: true });
    patchConfig(cfg);
    for (const f of cfg.files) {
        const out = path.join(dest, f);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        let text = fs.readFileSync(path.join(srcDir, f), "utf8");
        if (patchFile) text = patchFile(f, text);
        fs.writeFileSync(out, text);
    }
    if (fs.existsSync(path.join(srcDir, "icon.png")))
        fs.copyFileSync(path.join(srcDir, "icon.png"), path.join(dest, "icon.png"));
    writeJson(path.join(dest, "pxt.json"), cfg);
    console.log(`bundled libs/${name} (${cfg.files.length} files, v${cfg.version})`);
}

// 1. LED strip driver the robot extension depends on.
bundleExtension(ws2812bDir, "ws2812b", cfg => {
    cfg.dependencies = { core: "file:../core" };
    cfg.testFiles = [];
    cfg.targetVersions = targetVersions;
});

// 2. The robot extension. Upstream loads its dependencies from GitHub; here
//    they resolve to the copies bundled in the target.
bundleExtension(robotDir, "microbit-robot", cfg => {
    cfg.dependencies = {
        core: "file:../core",
        radio: "file:../radio",
        ws2812b: "file:../ws2812b"
    };
    cfg.testFiles = [];
    cfg.public = true;
    cfg.targetVersions = targetVersions;
    if (!keepNativeStorage) cfg.files = cfg.files.filter(f => f !== "storage.cpp");
}, (file, text) => {
    // Without storage.cpp the two calibration shims have no native code, so
    // their TypeScript bodies run instead (no calibration saved to flash).
    if (!keepNativeStorage && file === "storage.ts") {
        const patched = text.replace(/^\s*\/\/% shim=robot::(write|read)Calibration\s*\n/gm, "");
        if (patched === text) throw new Error("storage.ts: calibration shims not found, upstream changed");
        return patched;
    }
    return text;
});

// 3. Register both as bundled extensions and point the robot simulator at the
//    copy of botsim shipped next to the editor. The real URL is filled in at
//    load time (scripts/make-site.mjs) because MakeCode wants an absolute URL
//    and the origin differs between localhost and a hosted copy.
const targetFile = path.join(targetDir, "pxtarget.json");
const target = readJson(targetFile);
for (const dir of ["libs/ws2812b", "libs/microbit-robot"])
    if (!target.bundleddirs.includes(dir)) target.bundleddirs.push(dir);
target.simulator.messageSimulators.robot = {
    url: "https://botsim.invalid/index.html?parentOrigin=$PARENT_ORIGIN$",
    aspectRatio: 1.22,
    permanent: true
};

// 4. Editor chrome. Drop the Microsoft and micro:bit logos (trademarks we may
//    not ship in a modified build) and the features that only work online.
const theme = target.appTheme;
for (const key of ["logo", "portraitLogo", "organizationLogo", "organizationWideLogo", "logoUrl",
    "organizationUrl", "homeScreenHero", "homeScreenHeroGallery", "tours", "usbDocs",
    "appFlashingTroubleshoot", "socialOptions", "cloudProfileIcon"])
    delete theme[key];
Object.assign(theme, {
    organization: "Built with Microsoft MakeCode",
    docMenu: [], // must stay an array: pxt staticpkg iterates it
    hasReferenceDocs: false,
    githubEditor: false,
    immersiveReader: false,
    selectLanguage: false,
    shareHomepageContent: false,
    timeMachine: false
});
if (theme.enabledFeatures) delete theme.enabledFeatures.aiErrorHelp;
Object.assign(target.cloud, {
    sharing: false, publishing: false, thumbnails: false, importing: false,
    githubPackages: false, cloudProviders: {}
});
writeJson(targetFile, target);

// A stylesheet of the light theme points at a file on makecode.microbit.org.
const lightCss = path.join(targetDir, "theme/color-themes/overrides/microbit-light-overrides.css");
fs.writeFileSync(lightCss, fs.readFileSync(lightCss, "utf8").replace(' url("/static/logo_texture.png") 0 0 repeat', ""));

// 5. No telemetry or feedback widgets: this build is for students and must
//    not call out to third parties when a machine happens to be online.
for (const f of ["apptracking.html", "apptrackingweb.html"])
    fs.writeFileSync(path.join(targetDir, "docfiles", f), "<!-- removed for offline classroom build -->\n");

console.log(`target prepared (native calibration storage: ${keepNativeStorage ? "kept" : "removed"})`);
