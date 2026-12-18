#!/usr/bin/env node
// Runs the MakeCode command line (pxt) that belongs to the target checkout in
// the current directory, so no global `pxt` install is needed.
const path = require("path");
const targetDir = process.cwd();
require(path.join(targetDir, "node_modules", "pxt-core", "built", "pxt.js")).mainCli(targetDir, process.argv.slice(2));
