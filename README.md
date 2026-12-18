# BotWorks Crew: First Shift

Robotics missions for micro:bit V2 robots, for grades 8 and 9. Teams write real MakeCode programs, test them on a simulated Elecfreaks Cutebot, and download the same program to a real robot. Everything runs offline.

**Status: Phase 1, offline test build.** There are no missions yet. This build proves the foundation: the MakeCode editor, the robot blocks and the robot simulator running with no network. See [docs/phase-1-findings.md](docs/phase-1-findings.md).

## Two ways to run it

| | Installable web app | Zip |
| --- | --- | --- |
| For | Chromebooks, and any computer with Chrome or Edge | Windows and Mac computers that never go online |
| Setup | Open the hosted link once while online, wait for "Ready to use offline", choose Install | Unzip, double-click the start file |
| Hosting | GitHub Pages | None |

## Build

Needs Node 22, git, bash and zip. About 5 minutes.

```sh
bash scripts/build.sh          # builds dist/app and dist/BotWorksCrew-FirstShift-offline.zip
node scripts/serve.mjs         # then open http://127.0.0.1:8377/botworks_crew/
node tests/offline-smoke.mjs   # offline end-to-end test (needs Playwright: npm ci && npx playwright install chromium)
```

Upstream versions are pinned in `upstream.json`. Set `BASE_PATH` if the app will be served under a different path than `/botworks_crew`.

## Layout

| Path | What it is |
| --- | --- |
| `scripts/build.sh` | The whole build, from pinned upstream sources to site and zip |
| `scripts/prepare-target.mjs` | Makes the robot extension part of the editor; removes telemetry, logos and online-only features |
| `scripts/make-site.mjs` | Assembles editor, simulator and launch page; writes the offline file list |
| `shell/` | Launch page, service worker, web app manifest, icons, starter program |
| `launchers/` | Start files and read-me that go into the zip |
| `tests/offline-smoke.mjs` | Loads the app, stops the server, checks simulator and `.hex` download |
| `.github/workflows/build.yml` | Builds and tests on every push; publishes to GitHub Pages from `main` only when the repository variable `PUBLISH_WEB_APP` is `true` (off by default) |

## Credits

Built with [Microsoft MakeCode for micro:bit](https://github.com/microsoft/pxt-microbit) and the [microbit-robot](https://github.com/microsoft/microbit-robot) extension and simulator, both MIT licensed. BotWorks Crew is not affiliated with or endorsed by Microsoft or the Micro:bit Educational Foundation.
