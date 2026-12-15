// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Portable Artifact contributors

// Tests of lib/spec-data.mjs: the copy of the published data of the specification in spec-data/.
// These tests do not use the network. "npm run spec-data -- --check" compares the copy with the site.

import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { compareSpecData, downloadSpecData, jsonFiles, SITE, SPEC_DATA_DIR, specDataFiles, writeSpecData } from '../lib/spec-data.mjs';

const temporary = [];
after(async () => { for (const folder of temporary) await rm(folder, { recursive: true, force: true }); });
async function tempDir() {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'pa-conformance-spec-data-'));
  temporary.push(folder);
  return folder;
}

/** A fetch that serves the files of a folder at the addresses of specDataFiles(site). */
function folderFetch(dir, site, { status = {} } = {}) {
  const byUrl = new Map(specDataFiles(site).map(item => [item.url, item.file]));
  const asked = [];
  const fetch = async url => {
    asked.push(url);
    const file = byUrl.get(url);
    if (file === undefined || status[file] === 404) return new Response('Not found', { status: 404 });
    return new Response(await readFile(path.join(dir, file)), { status: 200 });
  };
  return { fetch, asked };
}

test('spec-data/ has each published file, and no other JSON file', async () => {
  assert.deepEqual(await jsonFiles(SPEC_DATA_DIR), specDataFiles().map(item => item.file));
  for (const { file } of specDataFiles()) JSON.parse(await readFile(path.join(SPEC_DATA_DIR, file), 'utf8'));
});

test('each file of spec-data/ comes from the address of the site', () => {
  const urls = Object.fromEntries(specDataFiles().map(item => [item.file, item.url]));
  assert.equal(SITE, 'https://portableartifact.org');
  assert.equal(urls['schemas/home.schema.json'], 'https://portableartifact.org/schemas/0.2/home.schema.json');
  assert.equal(urls['schemas/tools/artifact_edit.input.json'], 'https://portableartifact.org/schemas/0.2/tools/artifact_edit.input.json');
  assert.equal(urls['requirements.json'], 'https://portableartifact.org/conformance/requirements.json');
  assert.equal(urls['client.json'], 'https://portableartifact.org/conformance/client.json');
});

test('each schema has the $id of its address', async () => {
  for (const { file, url } of specDataFiles()) {
    if (!file.startsWith('schemas/')) continue;
    assert.equal(JSON.parse(await readFile(path.join(SPEC_DATA_DIR, file), 'utf8')).$id, url, file);
  }
});

test('downloadSpecData gets each file, and compareSpecData and writeSpecData find and repair each difference', async () => {
  const site = 'https://site.example/';
  const { fetch, asked } = folderFetch(SPEC_DATA_DIR, site);
  const want = await downloadSpecData({ site, fetch });
  assert.deepEqual(asked, specDataFiles(site).map(item => item.url));
  assert.ok(asked.every(url => url.startsWith('https://site.example/') && !url.startsWith('https://site.example//')));
  assert.deepEqual(await compareSpecData(want), [], 'the copy agrees with itself');

  const dir = path.join(await tempDir(), 'spec-data');
  const first = await writeSpecData(want, dir);
  assert.equal(first.changed.length, first.files.length);
  assert.deepEqual(await jsonFiles(dir), [...want.keys()]);
  await writeFile(path.join(dir, 'requirements.json'), '{}');
  await writeFile(path.join(dir, 'schemas', 'tools', 'extra.json'), '{}');
  await rm(path.join(dir, 'schemas', 'tools', 'artifact_edit.input.json'));
  assert.deepEqual(await compareSpecData(want, dir), [
    { file: 'requirements.json', problem: 'different' },
    { file: 'schemas/tools/artifact_edit.input.json', problem: 'missing' },
    { file: 'schemas/tools/extra.json', problem: 'extra' },
  ]);
  const again = await writeSpecData(want, dir);
  assert.deepEqual([again.changed.length, again.removed], [2, ['schemas/tools/extra.json']]);
  assert.deepEqual(await compareSpecData(want, dir), []);
});

test('downloadSpecData fails when a file is not there or is not JSON', async () => {
  const site = 'https://site.example';
  const { fetch } = folderFetch(SPEC_DATA_DIR, site, { status: { 'client.json': 404 } });
  await assert.rejects(downloadSpecData({ site, fetch }), { code: 'DOWNLOAD', message: /client\.json.*404/ });
  const dir = await tempDir();
  await cp(SPEC_DATA_DIR, dir, { recursive: true });
  await writeFile(path.join(dir, 'requirements.json'), 'not JSON');
  await assert.rejects(downloadSpecData({ site, fetch: folderFetch(dir, site).fetch }), { code: 'DOWNLOAD', message: /requirements\.json/ });
});
