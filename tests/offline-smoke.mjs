#!/usr/bin/env node
// End-to-end offline check of the assembled app.
//
//   node tests/offline-smoke.mjs [app root, default dist/app] [base path, default /botworks_crew]
//
// 1. Serves the app locally and opens it in headless Chromium. Every request
//    that is not to the local server is blocked and counted as a failure.
// 2. Waits until the page reports "Ready to use offline".
// 3. Stops the server, then reloads: from here on nothing can come from the
//    network, only from the copy the service worker saved.
// 4. Checks that the editor opens the Cutebot starter, that the micro:bit
//    program and the robot simulator exchange motor and sensor messages, that
//    the program shows as blocks, and that "Download as File" produces a .hex
//    with a micro:bit V2 section.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appRoot = path.resolve(process.argv[2] || path.join(repoRoot, "dist/app"));
const base = process.argv[3] || "/botworks_crew";
const port = 8400 + Math.floor(Math.random() * 500);
const outDir = path.join(repoRoot, "dist", "test-results");
fs.mkdirSync(outDir, { recursive: true });

const results = [];
const check = (name, ok, detail = "") => {
    results.push({ name, ok: !!ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
};

// To test another server (for example a start file from the zip), set
// BOTWORKS_TEST_URL to the app address and BOTWORKS_TEST_SERVER_PID to the
// process to stop for the offline half.
const externalUrl = process.env.BOTWORKS_TEST_URL;
const externalPid = Number(process.env.BOTWORKS_TEST_SERVER_PID || 0);
let server, stopServer;
if (externalUrl) {
    stopServer = async () => { if (externalPid) process.kill(externalPid); await new Promise(r => setTimeout(r, 1500)); };
} else {
    server = spawn(process.execPath, [path.join(repoRoot, "scripts/serve.mjs"), appRoot, String(port)], { stdio: ["ignore", "pipe", "inherit"] });
    await new Promise(resolve => server.stdout.once("data", resolve));
    stopServer = () => new Promise(resolve => { server.once("exit", resolve); server.kill(); });
}
const appUrl = externalUrl || `http://127.0.0.1:${port}${base}/`;
const origin = new URL(appUrl).origin;

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
const blocked = new Set();
const httpErrors = new Set();
await context.route("**/*", route => {
    const url = route.request().url();
    if (url.startsWith(origin + "/") || /^(data|blob|about):/.test(url)) return route.continue();
    blocked.add(url.slice(0, 120));
    return route.abort();
});
// Count the robot messages that pass through the editor page: "state" goes
// from the micro:bit program to the robot simulator, "sensors" comes back.
await context.addInitScript(() => {
    if (!/\/editor\/index\.html$/.test(location.pathname)) return;
    const seen = window.__robot = { state: 0, moving: 0, sensors: 0, distance: null, product: null };
    window.addEventListener("message", ev => {
        const d = ev.data;
        if (!d || d.type !== "messagepacket" || d.channel !== "robot") return;
        try {
            const m = JSON.parse(new TextDecoder().decode(new Uint8Array(d.data)));
            if (m.type === "state") { seen.state++; seen.product = m.productId; if (m.motorLeft || m.motorRight) seen.moving++; }
            if (m.type === "sensors") { seen.sensors++; seen.distance = m.obstacleDistance; }
        } catch (e) { /* not a robot message */ }
    });
});

const page = await context.newPage();
page.on("response", r => { if (r.status() >= 400) httpErrors.add(`${r.status()} ${r.url().slice(0, 120)}`); });
const editorFrame = () => page.frames().find(f => /\/editor\/index\.html/.test(f.url()));
const robotCounts = async () => (await editorFrame()?.evaluate(() => window.__robot)) || {};
const waitForRobot = async label => {
    const deadline = Date.now() + 90000;
    let counts = {};
    while (Date.now() < deadline) {
        counts = await robotCounts().catch(() => ({}));
        if (counts.moving > 20 && counts.sensors > 20) break;
        await page.waitForTimeout(1000);
    }
    check(`${label}: micro:bit program drives the simulated robot`, counts.moving > 20, `${counts.moving || 0} motor messages`);
    check(`${label}: robot simulator sends sensor readings back`, counts.sensors > 20, `${counts.sensors || 0} sensor messages, distance ${counts.distance} cm`);
    check(`${label}: simulated robot is the Cutebot`, counts.product === 0x3818d146, `product id 0x${(counts.product || 0).toString(16)}`);
};

try {
    // ---- Online once: first visit saves the app ----
    await page.goto(appUrl, { waitUntil: "load" });
    await page.waitForFunction(() => document.querySelector("#offline").dataset.state === "ready", null, { timeout: 180000 })
        .then(() => check("first visit: offline copy saved", true), e => check("first visit: offline copy saved", false, e.message.split("\n")[0]));
    await waitForRobot("first visit");
    const info = JSON.parse(fs.readFileSync(path.join(appRoot, base, "build-info.json"), "utf8"));
    const cached = await page.evaluate(async () => {
        const names = (await caches.keys()).filter(n => n.startsWith("botworks-"));
        return { names, count: names.length ? (await (await caches.open(names[0])).keys()).length : 0 };
    });
    check("every file of the build is in the offline copy", cached.count === info.fileCount, `${cached.count} of ${info.fileCount} files, ${(info.bytes / 1048576).toFixed(1)} MB`);
    check("no requests to other servers", blocked.size === 0, [...blocked].join(", "));
    check("no missing files", httpErrors.size === 0, [...httpErrors].join(", "));

    // ---- Server off: everything must come from the saved copy ----
    await stopServer();
    await page.reload({ waitUntil: "load" }).then(
        () => check("server off: app reloads", true),
        e => check("server off: app reloads", false, e.message.split("\n")[0]));
    await waitForRobot("server off");

    const editor = page.frameLocator("#editor");
    await editor.getByText("Blocks", { exact: true }).first().click();
    await editor.getByText("robot motor tank").first().waitFor({ timeout: 60000 })
        .then(() => check("server off: program opens as blocks with robot blocks", true),
            e => check("server off: program opens as blocks with robot blocks", false, e.message.split("\n")[0]));
    await page.screenshot({ path: path.join(outDir, "offline-blocks.png") });

    const download = page.waitForEvent("download", { timeout: 90000 }).catch(() => null);
    await editor.locator('[title="Download options"]:visible').first().click();
    await editor.locator('[aria-label="Download as File"]:visible').first().click();
    const file = await download;
    check("server off: Download as File produces a file", !!file, file ? file.suggestedFilename() : "no download");
    if (file) {
        const hexPath = path.join(outDir, file.suggestedFilename());
        await file.saveAs(hexPath);
        const lines = fs.readFileSync(hexPath, "utf8").split(/\r?\n/).filter(Boolean);
        const sumOk = l => /^:[0-9A-F]+$/i.test(l) && l.length % 2 === 1
            && (l.slice(1).match(/../g).reduce((a, b) => a + parseInt(b, 16), 0) & 0xff) === 0;
        const bad = lines.filter(l => !sumOk(l)).length;
        check(".hex is valid Intel HEX", bad === 0 && lines.at(-1) === ":00000001FF", `${lines.length} records, ${(fs.statSync(hexPath).size / 1024).toFixed(0)} KB, ${bad} bad`);
        // Universal hex: each section starts with a block-start record
        // (type 0A) carrying the board id. 9903/9904 is micro:bit V2.
        const boards = new Set(lines.filter(l => /^:0400000A/i.test(l)).map(l => l.slice(9, 13).toUpperCase()));
        check(".hex has a micro:bit V2 section", boards.has("9903") || boards.has("9904"), `board ids: ${[...boards].join(", ") || "none"}`);
    }
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(outDir, "offline-after-download.png") });
} catch (e) {
    check("test ran to the end", false, String(e.message || e).split("\n")[0]);
    await page.screenshot({ path: path.join(outDir, "failure.png") }).catch(() => { });
} finally {
    await browser.close();
    if (server) server.kill();
}

const failed = results.filter(r => !r.ok);
fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify(results, null, 2));
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
