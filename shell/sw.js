// BotWorks Crew offline service worker.
// Saves every file of this build on first visit, then answers from that copy
// so the app keeps working with no network at all.
const BUILD_ID = "@BUILD_ID@";
const BASE = "@BASE@";
const CACHE = "botworks-" + BUILD_ID;
const channel = new BroadcastChannel("botworks-sw");
const report = msg => channel.postMessage({ buildId: BUILD_ID, ...msg });

const urlFor = file => new URL(file.split("/").map(encodeURIComponent).join("/"), self.registration.scope).href;

async function precache() {
    const manifest = await (await fetch(urlFor("precache-manifest.json"), { cache: "no-store" })).json();
    const cache = await caches.open(CACHE);
    const have = new Set((await cache.keys()).map(r => r.url));
    const todo = manifest.files.filter(f => !have.has(urlFor(f)));
    const total = manifest.files.length;
    let done = total - todo.length;
    report({ state: "saving", done, total });
    const worker = async () => {
        for (let file = todo.pop(); file !== undefined; file = todo.pop()) {
            const url = urlFor(file);
            const response = await fetch(url, { cache: "no-store" });
            if (!response.ok) throw new Error(`${response.status} for ${file}`);
            await cache.put(url, response);
            if (++done % 10 === 0 || done === total) report({ state: "saving", done, total });
        }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
}

self.addEventListener("install", event => {
    event.waitUntil(precache().then(
        // First install takes over at once. An update waits until every tab
        // is closed, so a class is never switched to a new build mid-lesson.
        () => self.registration.active ? undefined : self.skipWaiting(),
        err => { report({ state: "error", message: String(err && err.message || err) }); throw err; }
    ));
});

self.addEventListener("activate", event => {
    event.waitUntil((async () => {
        for (const name of await caches.keys())
            if (name.startsWith("botworks-") && name !== CACHE) await caches.delete(name);
        await self.clients.claim();
        report({ state: "ready" });
    })());
});

self.addEventListener("message", event => {
    if (event.data === "status")
        caches.has(CACHE).then(ok => report({ state: ok && self.registration.active ? "ready" : "saving" }));
});

self.addEventListener("fetch", event => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE + "/")) return;
    event.respondWith((async () => {
        // Files are stored by path; query strings (editor and simulator
        // options) do not change which file is served.
        const key = url.origin + (url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname);
        const cache = await caches.open(CACHE);
        const hit = await cache.match(key);
        if (hit) return hit;
        try {
            return await fetch(request);
        } catch (e) {
            return new Response("Offline, and this file is not part of the saved app: " + url.pathname,
                { status: 504, headers: { "Content-Type": "text/plain" } });
        }
    })());
});
