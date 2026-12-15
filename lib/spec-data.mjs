// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Portable Artifact contributors

// The copy of the published data of the specification that the suite uses.
//
// The folder spec-data/ holds a copy of these files of https://portableartifact.org:
//   spec-data/schemas/<name>.schema.json          from /schemas/<version>/<name>.schema.json
//   spec-data/schemas/tools/<tool>.<part>.json    from /schemas/<version>/tools/<tool>.<part>.json
//   spec-data/requirements.json                   from /conformance/requirements.json
//   spec-data/client.json                         from /conformance/client.json
// The suite and its self tests read only the copy, never the network. Do not edit the copy:
// "npm run spec-data" downloads it again, and "npm run spec-data -- --check" compares it with the site.

import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SPEC_VERSION = '0.2';
export const SITE = 'https://portableartifact.org';

const SUITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The folder of the copy. */
export const SPEC_DATA_DIR = path.join(SUITE_ROOT, 'spec-data');

/** The documents that have a schema of their own. */
export const SCHEMA_DOCUMENTS = Object.freeze(['descriptor', 'history', 'home', 'operations', 'runtime']);
/** The tools that have a published input and output schema. */
export const SCHEMA_TOOLS = Object.freeze([
  'artifact_create', 'artifact_describe', 'artifact_edit', 'artifact_export', 'artifact_history', 'artifact_import',
  'artifact_list', 'artifact_read', 'artifact_render', 'artifact_storage_read', 'artifact_storage_write', 'artifact_upload',
]);
/** The files of the conformance section of the site. */
export const CONFORMANCE_FILES = Object.freeze(['requirements.json', 'client.json']);

const MAX_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const ATTEMPTS = 3;

/** Each file of the copy and its address on the site, sorted by file. -> [ { file, url } ] */
export function specDataFiles(site = SITE) {
  const base = String(site).replace(/\/+$/, '');
  const out = [];
  for (const name of SCHEMA_DOCUMENTS) out.push({ file: `schemas/${name}.schema.json`, url: `${base}/schemas/${SPEC_VERSION}/${name}.schema.json` });
  for (const tool of SCHEMA_TOOLS) {
    for (const part of ['input', 'output']) out.push({ file: `schemas/tools/${tool}.${part}.json`, url: `${base}/schemas/${SPEC_VERSION}/tools/${tool}.${part}.json` });
  }
  for (const name of CONFORMANCE_FILES) out.push({ file: name, url: `${base}/conformance/${name}` });
  return out.sort((a, b) => (a.file < b.file ? -1 : 1));
}

/** The names of the JSON files of a folder, relative to it and with "/" between the parts, sorted. */
export async function jsonFiles(dir) {
  const out = [];
  const walk = async (folder, prefix) => {
    let entries;
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT') return;
      throw error;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) await walk(path.join(folder, entry.name), `${prefix}${entry.name}/`);
      else if (entry.isFile() && entry.name.endsWith('.json')) out.push(`${prefix}${entry.name}`);
    }
  };
  await walk(dir, '');
  return out.sort();
}

// One file. A network problem or a timeout gets a second and a third attempt. A status that is not 200 and a
// body that is not JSON do not.
async function downloadOne(url, fetch) {
  let last;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    let response;
    try {
      response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      last = error;
      continue;
    }
    try {
      if (response.status !== 200) throw new Error(`the status is ${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > MAX_BYTES) throw new Error(`it has more than ${MAX_BYTES} bytes`);
      JSON.parse(bytes.toString('utf8'));
      return bytes;
    } catch (error) {
      last = error;
      break;
    }
  }
  throw Object.assign(new Error(`The download of ${url} failed: ${last?.message ?? last}`), { code: 'DOWNLOAD' });
}

/**
 * Downloads each file of specDataFiles(site). -> Map from file to its bytes (a Buffer).
 * Each file must come with the status 200 and must be JSON. Else the function throws an Error with the code 'DOWNLOAD'.
 */
export async function downloadSpecData({ site = SITE, fetch = globalThis.fetch } = {}) {
  const files = new Map();
  for (const { file, url } of specDataFiles(site)) {
    files.set(file, await downloadOne(url, fetch));
  }
  return files;
}

/**
 * Compares the copy in `dir` with the files in `want` (a Map from file to bytes), byte for byte.
 * -> [ { file, problem: 'missing' | 'different' | 'extra' } ], sorted by file. Empty when the two agree.
 */
export async function compareSpecData(want, dir = SPEC_DATA_DIR) {
  const have = new Set(await jsonFiles(dir));
  const problems = [];
  for (const [file, bytes] of want) {
    if (!have.has(file)) problems.push({ file, problem: 'missing' });
    else if (!(await readFile(path.join(dir, file))).equals(bytes)) problems.push({ file, problem: 'different' });
  }
  for (const file of have) if (!want.has(file)) problems.push({ file, problem: 'extra' });
  return problems.sort((a, b) => (a.file < b.file ? -1 : 1));
}

/**
 * Writes the files in `want` to `dir`, and removes each JSON file of `dir` that is not in `want`.
 * -> { dir, files: [file], changed: [file], removed: [file] }
 */
export async function writeSpecData(want, dir = SPEC_DATA_DIR) {
  const changed = [];
  const removed = [];
  for (const { file, problem } of await compareSpecData(want, dir)) {
    const target = path.join(dir, file);
    if (problem === 'extra') {
      await rm(target);
      removed.push(file);
    } else {
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, want.get(file));
      changed.push(file);
    }
  }
  return { dir, files: [...want.keys()], changed, removed };
}
