import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkBody,
  checkPullRequest,
  checkTitle,
  REQUIRED_SECTIONS,
} from '../check-pr-format.mjs';

const goodBody = [
  '## Problem',
  'Something broke.',
  '',
  '## Solution',
  'Fixed it.',
  '',
  '## User impact',
  '```typescript',
  'await pc.index.describe("x");',
  '```',
  '',
  '## Concepts used',
  'The API accepts this option.',
  '',
  '## Notes for reviewers',
  'None.',
  '',
  '## Testing / Evidence',
  'Unit tests passed.',
].join('\n');

test('accepts conventional-commits titles', () => {
  for (const title of [
    'fix: handle empty namespace',
    'feat(documents): add search',
    'refactor(data)!: drop legacy shape',
    'build!: require node 22',
    'revert: undo #12',
  ]) {
    assert.deepEqual(checkTitle(title), [], title);
  }
});

test('rejects bad titles with the rule that failed', () => {
  assert.match(checkTitle('Fix the thing')[0], /must match/);
  assert.match(checkTitle('Fix: thing').join(), /lower-case/);
  assert.match(checkTitle('feature: thing').join(), /not one of/);
  assert.match(checkTitle('fix: ').join(), /must not be empty/);
  assert.match(checkTitle('fix(): thing').join(), /scope/);
  assert.match(checkTitle('fix:thing').join(), /space after the colon/);
  assert.match(
    checkTitle('fix:handle edge: case').join(),
    /space after the colon/,
  );
});

test('accepts the expected body, including CRLF and trailing spaces', () => {
  assert.deepEqual(checkBody(goodBody), []);
  const crlf = goodBody
    .replace('## Problem', '## Problem   ')
    .replace(/\n/g, '\r\n');
  assert.deepEqual(checkBody(crlf), []);
});

test('reports missing, empty, and misordered sections', () => {
  assert.equal(checkBody('').length, REQUIRED_SECTIONS.length);
  const empty = goodBody.replace('Fixed it.', '');
  assert.deepEqual(checkBody(empty), ['`## Solution` section is empty.']);
  const swapped = goodBody
    .replace('## Problem', '## TMP')
    .replace('## Solution', '## Problem')
    .replace('## TMP', '## Solution');
  assert.deepEqual(checkBody(swapped), [
    '`## Solution` must come after `## Problem`.',
  ]);
});

test('requires a fenced code block under User impact', () => {
  const noFence = goodBody.replace(/```typescript\n(.*)\n```/, '$1');
  assert.deepEqual(checkBody(noFence), [
    '`## User impact` section must contain a fenced code block.',
  ]);
  const fenceElsewhere = goodBody
    .replace('Fixed it.', '```\ncode\n```')
    .replace(/```typescript\n(.*)\n```/, '$1');
  assert.equal(checkBody(fenceElsewhere).length, 1);
});

test('ignores headings inside code blocks', () => {
  const body = '## Problem\n```\n## Solution\n```\n## User impact\n```\nx\n```';
  assert.match(checkBody(body)[0], /Solution/);
});

test('exempts dependency bots and checks drafts', () => {
  assert.ok(
    checkPullRequest({
      title: 'x',
      body: '',
      author: 'dependabot[bot]',
      draft: false,
    }).skipped,
  );
  assert.equal(
    checkPullRequest({ title: 'x', body: '', author: 'someone', draft: true })
      .skipped,
    null,
  );
  const r = checkPullRequest({
    title: 'x',
    body: '',
    author: 'someone',
    draft: false,
  });
  assert.equal(r.skipped, null);
  assert.ok(r.errors.length > 0);
});

test('follows CommonMark fence rules for inline backticks and info strings', () => {
  const inline = goodBody.replace(
    '## Problem\n',
    '## Problem\n```npm ci``` fails on Node 24\n',
  );
  assert.deepEqual(checkBody(inline), []);
  const infoInside =
    '## Problem\np\n## Solution\n```\n```typescript\n## User impact\n```';
  assert.match(checkBody(infoInside)[0], /User impact/);
  const notClosed =
    '## Problem\np\n## Solution\ns\n## User impact\n```\nx\n```typescript';
  assert.match(checkBody(notClosed).join('\n'), /fenced code block/);
});

test('accepts the H1 headings emitted by no-mistakes', () => {
  assert.deepEqual(checkBody(goodBody.replace(/^## /gm, '# ')), []);
});

test('rejects server references and permits SDK source paths', () => {
  const args = { title: 'fix: handle edge cases', author: 'reviewer' };
  assert.deepEqual(
    checkPullRequest({ ...args, body: goodBody + '\nSee src/data/index.ts.' })
      .errors,
    [],
  );
  assert.match(
    checkPullRequest({ ...args, body: goodBody + '\nSee svc-test/src/lib.rs.' })
      .errors[0],
    /server internals/,
  );
});
