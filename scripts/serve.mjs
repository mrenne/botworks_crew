#!/usr/bin/env node
// Static file server for local testing.
//   node scripts/serve.mjs [root dir] [port]
// With the default root the app is at http://127.0.0.1:8377/botworks_crew/
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] || "dist/app");
const port = Number(process.argv[3] || 8377);
const types = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
    ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif", ".ico": "image/x-icon", ".woff": "font/woff",
    ".woff2": "font/woff2", ".ttf": "font/ttf", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg",
    ".txt": "text/plain; charset=utf-8", ".ts": "text/plain; charset=utf-8", ".hex": "application/octet-stream"
};
http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split(/[?#]/)[0]);
    let file = path.join(root, urlPath);
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
    fs.stat(file, (err, stat) => {
        if (!err && stat.isDirectory()) {
            if (!urlPath.endsWith("/")) { res.writeHead(301, { Location: urlPath + "/" }); return res.end(); }
            file = path.join(file, "index.html");
        }
        fs.readFile(file, (err2, data) => {
            if (err2) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("Not found: " + urlPath); }
            res.writeHead(200, {
                "Content-Type": types[path.extname(file).toLowerCase()] || "application/octet-stream",
                "Cache-Control": "no-cache"
            });
            res.end(data);
        });
    });
}).listen(port, "127.0.0.1", () => console.log(`Serving ${root} at http://127.0.0.1:${port}/`));
