#!/usr/bin/env bash
# Builds the offline app from pinned upstream sources (see upstream.json).
#
#   scripts/build.sh
#
# Output:
#   dist/app/<base>/                       the site (GitHub Pages content, and what the zip serves)
#   dist/BotWorksCrew-FirstShift-offline.zip   site + start files for Windows and Mac
#
# Environment:
#   BASE_PATH              URL path the app is served under (default /botworks_crew,
#                          which matches https://<user>.github.io/botworks_crew/)
#   WORK_DIR               where upstream sources are cloned and built (default .work)
#   ROBOT_NATIVE_STORAGE   see scripts/prepare-target.mjs (default 0)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${WORK_DIR:-$ROOT/.work}"
BASE_PATH="/$(echo "${BASE_PATH:-/botworks_crew}" | sed 's#^/*##; s#/*$##')"
DIST="$ROOT/dist"
pin() { node -p "require('$ROOT/upstream.json')['$1']['$2']"; }
step() { printf '\n==> %s\n' "$*"; }

# Run a network command, trying again after a short wait if it fails.
retry() {
    local attempt
    for attempt in 1 2 3 4; do
        "$@" && return 0
        [ "$attempt" = 4 ] && break
        echo "  failed (attempt $attempt of 4), retrying in $((attempt * 5)) s: $1 $2" >&2
        sleep $((attempt * 5))
    done
    return 1
}

# Clone one upstream repository at its pinned tag and check the commit.
fetch() {
    local name="$1" dir="$WORK/$1"
    local repo tag commit
    repo="$(pin "$name" repo)"; tag="$(pin "$name" tag)"; commit="$(pin "$name" commit)"
    if [ ! -d "$dir/.git" ]; then
        rm -rf "$dir"
        retry git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$tag" "$repo" "$dir"
    fi
    local head; head="$(git -C "$dir" rev-parse HEAD)"
    if [ "$head" != "$commit" ]; then
        echo "error: $name is at $head but upstream.json pins $commit ($tag)" >&2
        exit 1
    fi
    # Undo patches from an earlier run so the build always starts from upstream.
    git -C "$dir" checkout --quiet -- .
}

mkdir -p "$WORK" "$DIST"

step "Fetching pinned sources"
fetch pxt-microbit
fetch microbit-robot
fetch pxt-ws2812b
TARGET="$WORK/pxt-microbit"

step "Installing the MakeCode toolchain"
(cd "$TARGET" && npm install --no-audit --no-fund --loglevel=error)

step "Seeding the precompiled micro:bit runtime (.hex cache)"
# The published npm package carries the runtime images for the stock editor,
# so downloads work without MakeCode's cloud compile service.
NPM_PKG="$WORK/npm-pxt-microbit"
if [ ! -d "$NPM_PKG/package/built/hexcache" ]; then
    rm -rf "$NPM_PKG" && mkdir -p "$NPM_PKG"
    (cd "$NPM_PKG" && npm pack --silent "$(pin pxt-microbit npm)" >/dev/null && tar xzf ./*.tgz)
fi
mkdir -p "$TARGET/built/hexcache"
cp "$NPM_PKG"/package/built/hexcache/*.hex "$TARGET/built/hexcache/"

step "Bundling the robot extension into the target"
rm -rf "$TARGET/libs/microbit-robot" "$TARGET/libs/ws2812b"
node "$ROOT/scripts/prepare-target.mjs" "$TARGET" "$WORK/microbit-robot" "$WORK/pxt-ws2812b"

step "Building the static editor (pxt staticpkg)"
# Messages about www.makecode.com are expected without network access: they
# are optional runtime images for extensions this build does not use.
(cd "$TARGET" && node "$ROOT/scripts/pxt.cjs" staticpkg --route "$BASE_PATH/editor" > "$WORK/staticpkg.log" 2>&1) \
    || { tail -40 "$WORK/staticpkg.log"; echo "error: pxt staticpkg failed, full log in $WORK/staticpkg.log" >&2; exit 1; }
PACKAGED="$TARGET/built/packaged$BASE_PATH/editor"
test -f "$PACKAGED/index.html"

step "Building the robot simulator (botsim)"
(cd "$WORK/microbit-robot/botsim" \
    && npm ci --no-audit --no-fund --loglevel=error \
    && PUBLIC_URL=. CI=false GENERATE_SOURCEMAP=false npm run build > "$WORK/botsim.log" 2>&1) \
    || { tail -40 "$WORK/botsim.log"; echo "error: botsim build failed" >&2; exit 1; }

step "Assembling the site"
LICENSES="$WORK/licenses"
rm -rf "$LICENSES" && mkdir -p "$LICENSES"
cp "$TARGET/LICENSE.txt" "$LICENSES/pxt-microbit-LICENSE.txt"
cp "$TARGET/THIRD-PARTY-NOTICES.txt" "$LICENSES/pxt-microbit-THIRD-PARTY-NOTICES.txt"
cp "$TARGET/node_modules/pxt-core/LICENSE" "$LICENSES/pxt-core-LICENSE.txt"
cp "$TARGET/node_modules/pxt-common-packages/LICENSE" "$LICENSES/pxt-common-packages-LICENSE.txt"
cp "$WORK/microbit-robot/LICENSE" "$LICENSES/microbit-robot-LICENSE.txt"
cp "$WORK/pxt-ws2812b/LICENSE" "$LICENSES/pxt-ws2812b-LICENSE.txt"
cat > "$LICENSES/README.txt" <<NOTICE
BotWorks Crew is built with these open-source projects. Their licence texts
are in this folder.

  Microsoft MakeCode for micro:bit (pxt-microbit) $(pin pxt-microbit tag)   https://github.com/microsoft/pxt-microbit
  Microsoft MakeCode core (pxt-core) and common packages          https://github.com/microsoft/pxt
  microbit-robot extension and simulator $(pin microbit-robot tag)            https://github.com/microsoft/microbit-robot
  pxt-ws2812b LED driver $(pin pxt-ws2812b tag)                            https://github.com/microsoft/pxt-ws2812b

Changes made for this build are listed in docs/phase-1-findings.md of the
BotWorks Crew repository. MICROSOFT and MAKECODE are trademarks of Microsoft
Corporation. MICRO:BIT is a trademark of the Micro:bit Educational
Foundation. BotWorks Crew is not affiliated with or endorsed by either.
NOTICE
rm -rf "$DIST/app"
node "$ROOT/scripts/make-site.mjs" --editor "$PACKAGED" --botsim "$WORK/microbit-robot/botsim/build" \
    --licenses "$LICENSES" --out "$DIST/app$BASE_PATH" --base "$BASE_PATH"

step "Packing the zip for Windows and Mac"
ZIP_NAME="BotWorksCrew-FirstShift-offline"
STAGE="$DIST/zip/$ZIP_NAME"
rm -rf "$DIST/zip" "$DIST/$ZIP_NAME.zip"
mkdir -p "$STAGE"
cp -R "$DIST/app" "$STAGE/app"
cp -R "$ROOT/launchers/." "$STAGE/"
sed -i.bak "s#@BASE@#$BASE_PATH#g" "$STAGE"/*.bat "$STAGE"/*.command "$STAGE"/launcher/server.ps1 "$STAGE"/*.txt
rm -f "$STAGE"/*.bak "$STAGE"/launcher/*.bak
chmod +x "$STAGE"/*.command
(cd "$DIST/zip" && zip -q -r -X "$DIST/$ZIP_NAME.zip" "$ZIP_NAME")
rm -rf "$DIST/zip"

step "Done"
du -sh "$DIST/app$BASE_PATH" "$DIST/$ZIP_NAME.zip"
echo "Try it:  node scripts/serve.mjs   then open http://127.0.0.1:8377$BASE_PATH/"
