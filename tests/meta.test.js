// SPDX-License-Identifier: Apache-2.0
// Release metadata must agree: package.json, src/version.js, CITATION.cff, .zenodo.json and the README.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json'));
const cff = read('CITATION.cff');
const zenodo = JSON.parse(read('.zenodo.json'));
const ORCID = '0000-0002-1041-814X';

test('CITATION.cff has the package version and a release date', () => {
  assert.equal(cff.match(/^version:\s*(\S+)/m)[1], pkg.version);
  assert.match(cff, /^date-released:\s*\d{4}-\d{2}-\d{2}\s*$/m);
});

test('the author and ORCID agree everywhere', () => {
  assert.match(cff, new RegExp(`orcid: "https://orcid.org/${ORCID}"`));
  assert.deepEqual(zenodo.creators, [{ name: 'Sandner, Daniel', orcid: ORCID }]);
  assert.ok(pkg.author.includes(ORCID));
  assert.ok(read('README.md').includes(ORCID));
});

test('Zenodo metadata is complete and leaves the version to the release tag', () => {
  for (const k of ['title', 'upload_type', 'description', 'license', 'keywords']) assert.ok(zenodo[k], k);
  assert.equal(zenodo.upload_type, 'software');
  assert.equal(zenodo.license, pkg.license);
  assert.equal(zenodo.title, cff.match(/^title:\s*"([^"]+)"/m)[1]);
  assert.equal(zenodo.version, undefined);
});

test('the release workflow attaches the file the build writes', () => {
  const wf = read('.github/workflows/release.yml');
  const built = read('scripts/build.mjs').match(/join\(root, '(dist\/[^']+\.html)'\)/)[1];
  assert.match(wf, /types: \[published\]/);
  assert.ok(wf.includes(`gh release upload "$TAG" ${built} `), `release.yml uploads ${built}`);
  assert.ok(wf.includes('npm run check'), 'the file is checked before it is attached');
});

test('the DOI for all versions agrees in CITATION.cff and the README', () => {
  const doi = cff.match(/^doi:\s*(\S+)/m)[1];
  assert.match(doi, /^10\.5281\/zenodo\.\d+$/);
  assert.match(cff, new RegExp(`value: ${doi.replace(/\./g, '\\.')}`));
  assert.ok(read('README.md').includes(`https://doi.org/${doi})`), 'README links the DOI');
  assert.ok(!('doi' in zenodo), 'Zenodo assigns the DOI itself');
});
