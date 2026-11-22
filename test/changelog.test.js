import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { rollChangelog } from '../.github/scripts/changelog-release.mjs';

const SAMPLE = `# Changelog

## [Unreleased]

### Added

- Something new.

[Unreleased]: https://github.com/prohand/gladys-grohesmarthome/commits/main
`;

test('the Unreleased section moves under the released version', () => {
  const rolled = rollChangelog(SAMPLE, '1.0.0', '2026-11-22');
  assert.match(
    rolled,
    /## \[Unreleased\]\n\n## \[1\.0\.0\] - 2026-11-22\n\n### Added\n\n- Something new\./,
  );
  assert.match(rolled, /\[Unreleased\]: .*\/compare\/v1\.0\.0\.\.\.HEAD/);
  assert.match(rolled, /\[1\.0\.0\]: .*\/releases\/tag\/v1\.0\.0/);
});

test('an empty Unreleased section still names the release', () => {
  const rolled = rollChangelog('## [Unreleased]\n', '1.0.1', '2026-11-23');
  assert.match(rolled, /## \[1\.0\.1\] - 2026-11-23\n\n- Maintenance release/);
});

test('the changelog of the repository has an Unreleased section and no hand-written version', async () => {
  const text = await readFile(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  assert.match(text, /^## \[Unreleased\]$/m);
});
