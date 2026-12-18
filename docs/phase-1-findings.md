# Phase 1 findings: MakeCode and the robot simulator, fully offline

2026-12-18 · build `114093e27523` · pxt-microbit v9.1.3, microbit-robot v2.7.4, pxt-ws2812b v0.1.2

**Result: it works in both forms.** One build gives an installable offline web app (for Chromebooks, hostable on GitHub Pages) and a 15 MB zip with start files for Windows and Mac. In both, students write MakeCode blocks, the program drives a simulated Cutebot, and Download produces a `.hex` file, all with no network.

The project owner has run the zip on their own computer and reported that it works. What is not proven yet needs hands and hardware: flashing a real micro:bit V2 on a Cutebot, installing on a school Chromebook, and running the start files on school-managed Windows and macOS machines. See [What still needs a person](#what-still-needs-a-person).

![The offline app with the server switched off: Cutebot starter program as blocks, micro:bit simulator, robot simulator](images/phase-1-offline-editor.png)

## What was tested

`tests/offline-smoke.mjs` drives headless Chromium. It blocks every request that is not to the local server, loads the app once, **stops the server**, reloads, and then checks the app. All 15 checks pass in three places: the build made in a sandbox with no access to MakeCode's servers (the numbers below), both start files from that zip, and the build GitHub Actions makes on every push.

| Check | Result |
| --- | --- |
| First visit saves the whole app for offline use | 271 files, 50.0 MB |
| Requests to any other server (Microsoft, GitHub, CDNs) | 0 |
| Server off: app reloads from the saved copy | Pass |
| Server off: micro:bit program drives the simulated robot | Pass, robot identified as the Cutebot |
| Server off: simulator sends sensor readings back to the program | Pass, line sensors change as the robot crosses the track |
| Server off: program opens as blocks, with the robot blocks | Pass |
| Server off: Download as File | `microbit-Cutebot-starter.hex`, 1.36 MB |
| `.hex` is valid and has a micro:bit V2 section | Pass (universal hex: V1 and V2 sections) |
| Chrome's web app install checks (manifest, icons, service worker) | No errors |
| Opening `index.html` straight from the folder (`file://`) | **Fails**, as the design doc expected |

## How it is built

`scripts/build.sh` does everything from pinned upstream tags (`upstream.json`). No MakeCode cloud service is needed at build time or run time.

1. **Editor.** Clones pxt-microbit v9.1.3 and runs `pxt staticpkg`. The precompiled micro:bit runtime (`.hex` cache) comes from the published `pxt-microbit@9.1.3` npm package.
2. **Robot blocks.** `scripts/prepare-target.mjs` copies microbit-robot and its LED driver (pxt-ws2812b) into the editor as built-in extensions. Upstream loads both from GitHub at run time; here a project just depends on `"microbit-robot": "*"`.
3. **Robot simulator.** Builds botsim from the microbit-robot repo and ships it next to the editor. The editor's "robot" simulator address is pointed at that local copy.
4. **Site.** `scripts/make-site.mjs` drops the parts the game never opens (the 190 MB docs folder, multiplayer, kiosk and so on), adds the launch page in `shell/`, and writes the list of files the service worker saves.
5. **Zip.** The same site plus start files from `launchers/`.

The launch page hosts the editor in an iframe in MakeCode's controller mode. The editor asks the page for its workspace and hands every save back. That is the hook Phase 2 needs for missions and team profiles, and it already works: the page loads the Cutebot starter and keeps the team's last program in the browser.

## Findings that change the plan

### 1. The zip needs a local web server, so it needs a start file

Browsers block the editor when it is opened from a file path. The zip therefore carries two start files that serve the folder to the same computer only (`localhost:8377`) and open the browser:

- **Windows:** a `.bat` that runs a small PowerShell script. PowerShell ships with Windows 10 and 11, so nothing is installed.
- **Mac:** a `.command` script that uses the Ruby that ships with macOS, or Python 3 if present.

Both passed the full offline test here, the Windows one under PowerShell 7 on Linux and the Mac one through its Python path.

On 2026-12-18 the project owner unzipped the build on their own computer and reported "Yes, it works." That is the first run on a real machine. Not recorded yet: which system it was (Windows or Mac), and whether Download and a run with Wi-Fi off were tried. Whichever start file that was, the other one has still not run on a real machine. Likely friction: school Windows machines that block scripts, and macOS Gatekeeper refusing a downloaded `.command` until the teacher right-clicks and chooses Open.

**Recommendation:** treat the installable web app as the main route on every platform, including Windows and Mac (Chrome and Edge install it the same way). Keep the zip for machines that can never go online.

### 2. The robot extension has one C++ file, and it was removed

microbit-robot includes `storage.cpp`, 30 lines that save motor drift and radio group to the micro:bit's flash. Any C++ in an extension means the micro:bit runtime must be recompiled, which normally happens in MakeCode's cloud. That cannot happen offline.

The build removes that file. Robot programs then use the stock runtime that is already in the `.hex` cache, so Download works offline for V1 and V2 with no compiler.

- **What is lost:** calibration is no longer remembered on the micro:bit between power cycles. Students set it in code with the `robot set motor drift` block, which is what mission 3 teaches anyway.
- **The alternative** (`ROBOT_NATIVE_STORAGE=1`) keeps the file but needs MakeCode's cloud compile service at build time. It is untested, because this sandbox cannot reach that service.

### 3. Students must not add extensions

Extensions from GitHub cannot load offline. In a build made without network access, seven built-in ones (audio-recording, audio-samples, bitmap, datalogger, devices, flashlog, settings) also lack a runtime in the offline cache, so Download would fail if a student added one. Radio, servo, Bluetooth, and the robot blocks are fine either way. Phase 2 should hide the Extensions button.

The GitHub Actions build can reach MakeCode's servers and comes out larger: 289 files and 64 MB installed, against 271 files and 50 MB. The 18 extra files are most likely those missing runtimes, fetched during `pxt staticpkg`. That was not confirmed, because the build artifacts cannot be downloaded into the sandbox.

### 4. The address is part of the build

`pxt staticpkg` writes absolute paths, so the path the app is served under is fixed at build time (`BASE_PATH`, default `/botworks_crew` to match `https://mrenne.github.io/botworks_crew/`). A custom domain means one rebuild with a different `BASE_PATH`.

Saved programs live in the browser per address. The hosted app and the zip copy do not share saves, and the zip always uses port 8377 so saves do not vanish between runs. Phase 2's export and import of team profiles covers moving between them.

### 5. Privacy and branding were handled in the build

- The stock editor loads a feedback widget (Usabilla) and sends telemetry to Microsoft. Both are removed, so a student machine that happens to be online contacts nobody.
- The Microsoft and micro:bit logos are removed. The header reads "Built with Microsoft MakeCode" and the footer says the app is not affiliated with either. Sign-in, sharing, GitHub and the online help menu are switched off.
- Upstream licence texts (all MIT) ship in `licenses/`.
- **Still open:** whether "Built with Microsoft MakeCode" is acceptable wording under Microsoft's trademark guidelines. The pxt-microbit README says to ask the MakeCode team when unsure.

## Smaller notes

- **Size.** 50 MB installed and 15 MB zipped when built without network; 64 MB and 21 MB from GitHub Actions (see finding 3). The stock static build is 240 MB; almost all of the saving is the docs folder.
- **The two builds are not byte-identical.** The starter program's `.hex` has 18,311 records from the sandbox build and 18,323 from GitHub Actions. Both pass every check. The cause is not known; a likely one is the version details MakeCode embeds in the file.
- **Updates.** A new build is saved in the background and only takes over once every tab of the app is closed, so a class is never switched mid-lesson.
- **Storage.** The page asks the browser to keep the saved copy when disk space runs low. Whether managed Chromebooks grant that is untested.
- **Arenas.** botsim has one map, "Test Map" (an oval line track with two boxes). In 45 seconds of driving, the line sensors changed but the distance sensor stayed at 40 cm, its apparent maximum. Mission arenas and sensor tuning are Phase 2 work in our copy of botsim (`botsim/src/maps`).
- **Upstream quirks the build works around.** Bundled extensions need a `targetVersions` entry or the target build crashes. `appTheme.docMenu` must stay an array for `pxt staticpkg`. The simulator's TypeScript build prints syntax errors, yet `sim.js` is byte-identical to the published one.
- **Lockfile.** pxt-microbit has no lockfile, so its indirect dependencies are not pinned. Two same-day sandbox builds produced the same build id.
- **Build time.** Under 3 minutes on GitHub Actions, including the test.

## What still needs a person

| Test | Why it matters |
| --- | --- |
| Flash the downloaded `.hex` to a micro:bit V2 on a Cutebot, by drag and drop and by WebUSB pairing | Nothing here can prove the program moves real motors |
| Install the web app on a school-managed Chromebook, switch off Wi-Fi, reopen | Managed devices can block installs or clear storage |
| Run the other start file (one system is confirmed by the owner, the other is not), and both on school-managed machines | Script blocking, Gatekeeper, and the Ruby path are untested |
| Publish the installable web app, when ready | Off by default. Switch Pages on (Settings > Pages > Source: GitHub Actions) and add the repository variable `PUBLISH_WEB_APP` = `true`; the next build on `main` then publishes it |

## Recommendation for Phase 2

Go ahead on this foundation. Start with the three planned missions (0, 2 and 9), and in the same phase: hide Extensions, add mission arenas to botsim, and replace the single saved program with team profiles using the controller-mode hook.
