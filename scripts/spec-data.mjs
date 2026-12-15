#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Portable Artifact contributors

// "npm run spec-data": downloads the published data of the specification to spec-data/.
// "npm run spec-data -- --check": compares spec-data/ with the site, and fails when they are different.
// The variable PA_SPEC_SITE can give a different site, for example a local copy of the site.

import { compareSpecData, downloadSpecData, SITE, SPEC_DATA_DIR, writeSpecData } from '../lib/spec-data.mjs';

const args = process.argv.slice(2);
const unknown = args.filter(arg => arg !== '--check');
if (unknown.length > 0) {
  process.stderr.write(`Unknown argument: ${unknown[0]}\nUsage: npm run spec-data [-- --check]\n`);
  process.exit(2);
}
const check = args.includes('--check');
const site = process.env.PA_SPEC_SITE || SITE;

let want;
try {
  want = await downloadSpecData({ site });
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exit(2);
}

if (check) {
  const problems = await compareSpecData(want);
  if (problems.length === 0) {
    process.stdout.write(`The ${want.size} files of spec-data/ are the same as those of ${site}.\n`);
    process.exit(0);
  }
  process.stdout.write(`${problems.map(item => `${item.problem.padEnd(10)} ${item.file}`).join('\n')}\n`);
  process.stdout.write(`spec-data/ is not the same as ${site}. Run "npm run spec-data" to download it again.\n`);
  process.exit(1);
}

const written = await writeSpecData(want);
process.stdout.write(`${written.files.length} files are in ${SPEC_DATA_DIR}. ${written.changed.length} changed, ${written.removed.length} removed.\n`);
