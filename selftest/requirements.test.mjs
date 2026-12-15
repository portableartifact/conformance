// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Portable Artifact contributors

// Tests of the maps from the tests and the scenarios to the requirement identifiers of the page "Conformance":
// lib/requirements.json and test-home/scenarios/requirements.json. The tests compare the maps with
// spec-data/requirements.json, the copy of https://portableartifact.org/conformance/requirements.json. The site makes
// that list from the tables of the page https://portableartifact.org/specification/0.2/conformance.

import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';

import { buildRequirementMaps, readRequirementSources, syncRequirementMaps } from '../lib/requirement-map.mjs';
import { clearTests, loadRequirements, registeredTests } from '../lib/runner.mjs';
import { REQUIREMENTS } from '../test-home/scenarios/ids.mjs';
import { SCENARIOS } from '../test-home/scenarios/index.mjs';

const TESTS = new URL('../tests/home/', import.meta.url);

const sources = await readRequirementSources();
assert.ok(sources !== null, 'spec-data/requirements.json is there. Run "npm run spec-data".');

/** The role of the requirements of each prefix of the identifier. */
const ROLES = { H: 'home', C: 'client', D: 'host', R: 'runtime' };

/** The published list: identifier -> label. */
function labels() {
  const out = new Map();
  for (const row of sources.published) {
    assert.match(String(row.id), /^[HCDR]-\d{2,3}$/, `${row.id} is an identifier`);
    assert.ok(!out.has(row.id), `${row.id} is there one time`);
    assert.equal(row.role, ROLES[row.id[0]], `${row.id} has the role of its prefix`);
    assert.ok(typeof row.text === 'string' && row.text.trim() !== '', `${row.id} has a text`);
    assert.match(String(row.section), /^\/specification\/0\.2(\/[a-z0-9_-]+)*(#[a-z0-9_-]+)?$/, `${row.id} has the address of its section`);
    out.set(row.id, row.label);
  }
  return out;
}

describe('the requirement maps', () => {
  let map;
  let names;
  let built;
  before(async () => {
    clearTests();
    for (const file of readdirSync(TESTS).filter(name => name.endsWith('.mjs')).sort()) await import(new URL(file, TESTS).href);
    names = registeredTests().map(item => item.name);
    const loaded = await loadRequirements();
    assert.deepEqual(loaded.warnings, []);
    ({ map } = loaded);
    built = buildRequirementMaps({ ...sources, tests: names, scenarios: SCENARIOS.map(item => item.name) });
  });
  after(() => clearTests());

  test('each name is the name of a test or of a scenario', () => {
    assert.ok(names.length > 500, `${names.length} tests`);
    assert.deepEqual([...map.keys()].filter(name => !names.includes(name)), []);
    assert.deepEqual(Object.keys(REQUIREMENTS).sort(), SCENARIOS.map(item => item.name).sort());
  });

  test('the published list has a label for each requirement', () => {
    const found = labels();
    assert.ok(found.size > 100, `${found.size} requirements`);
    assert.deepEqual([...found].filter(([, label]) => label !== 'tested' && label !== 'attested'), []);
  });

  test('each identifier, also those of the client scenarios, is in the published list', () => {
    const found = labels();
    const wrong = [...map, ...Object.entries(REQUIREMENTS)].flatMap(([name, ids]) => ids.filter(id => !found.has(id)).map(id => `${name}: ${id}`));
    assert.deepEqual(wrong, []);
  });

  test('each rule of lib/requirement-rules.json is a published requirement, and the two maps are up to date', async () => {
    assert.deepEqual(built.problems, []);
    assert.deepEqual(await syncRequirementMaps(built), [], 'Run "pa-conformance requirements --write".');
  });

  // The page gives the label. A requirement with no test or scenario cannot have the label "tested" in a release, so
  // this test prints each one. It does not fail: the page is not a part of the suite.
  test('the requirements with the label "tested" that have no test and no scenario', t => {
    for (const row of built.uncovered.filter(item => item.label === 'tested')) t.diagnostic(`${row.id} has the label "tested" and no test or scenario: ${row.text}`);
  });
});

test('the program finds a rule by its text when the number changed, and tells each part that does not agree', () => {
  const published = [
    { id: 'H-001', section: '/a#one', text: 'The home does one thing.', label: 'tested' },
    { id: 'H-002', section: '/a#two', text: 'The home does a new thing.', label: 'tested' },
    { id: 'H-003', section: '/a#one', text: 'The same words.', label: 'tested' },
    { id: 'H-004', section: '/a#two', text: 'The same words.', label: 'tested' },
  ];
  const tests = ['home/a/one', 'home/a/two', 'home/b'];
  const build = rules => buildRequirementMaps({ rules, published, tests, scenarios: ['first', 'second'] });
  const good = build([
    { id: 'H-77', section: '/b#moved', text: 'The home  does one thing.', tests: ['home/a/*'], also_scenarios: ['second'] },
    { id: 'H-78', section: '/a#two', text: 'The same words.', tests: ['home/a/one'], scenarios: ['second'] },
  ]);
  assert.deepEqual(good.problems, []);
  assert.deepEqual(good.tests, { 'home/a/one': ['H-001', 'H-004'], 'home/a/two': ['H-001'] });
  assert.deepEqual(good.scenarios, { first: [], second: ['H-004', 'H-001'] }, 'the main requirement is first');
  assert.deepEqual(good.uncovered.map(row => row.id), ['H-002', 'H-003']);
  const bad = build([
    { id: 'H-002', section: '/a#two', text: 'The home does an old thing.', tests: ['home/b'] },
    { id: 'H-001', section: '/a#one', text: 'The home does one thing.', tests: ['home/c', 'home/z/*'], scenarios: ['third'] },
    { section: '/c', text: 'The same words.', tests: ['home/b'] },
  ]);
  assert.deepEqual(bad.tests, {});
  assert.equal(bad.problems.length, 5);
  assert.match(bad.problems[0], /an old thing.*H-002 is now "The home does a new thing\."/);
});
