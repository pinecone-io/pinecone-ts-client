#!/usr/bin/env node
// Checks a pull request's title and description against the house format.
// Kept dependency-free so the workflow runs it without `npm ci`.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const TITLE_TYPES = [
  'feat',
  'fix',
  'docs',
  'refactor',
  'test',
  'chore',
  'ci',
  'build',
  'perf',
  'style',
  'revert',
];

export const REQUIRED_SECTIONS = [
  'Problem',
  'Solution',
  'User impact',
  'Concepts used',
  'Notes for reviewers',
  'Testing / Evidence',
];

export const EXEMPT_AUTHORS = [
  'dependabot[bot]',
  'renovate[bot]',
  'github-actions[bot]',
];

const FORMAT_POINTER = `Expected title \`type(scope)!: description\` and these ordered sections: ${REQUIRED_SECTIONS.join(', ')}. Include a fenced code block under User impact.`;
const SERVER_REFERENCE =
  /\bpinecone-db\b|(?<![\w.-])(?:pc|svc)-[a-z0-9]+(?:-[a-z0-9]+)*\/[\w./:-]*|(?<![\w.-])svc-[a-z0-9]+(?:-[a-z0-9]+)*/gi;

export function checkTitle(title) {
  const errors = [];
  const t = (title ?? '').trim();
  const match = /^([A-Za-z]+)(\(([^()]*)\))?(!)?:( ?)(.*)$/.exec(t);
  if (!match) {
    errors.push(
      'Title must match `type(optional-scope)!: description`, for example `fix(data): handle empty namespace`.',
    );
    return errors;
  }
  const [, type, scopeGroup, scope, , space, description] = match;
  if (type !== type.toLowerCase()) {
    errors.push(`Title type \`${type}\` must be lower-case.`);
  }
  if (!TITLE_TYPES.includes(type.toLowerCase())) {
    errors.push(
      `Title type \`${type}\` is not one of: ${TITLE_TYPES.join(', ')}.`,
    );
  }
  if (scopeGroup !== undefined && scope.trim() === '') {
    errors.push(
      'Title scope, when given, must not be empty: use `type: description` or `type(scope): description`.',
    );
  }
  if (space === '' && description.trim() !== '') {
    errors.push('Title needs a space after the colon: `type: description`.');
  }
  if (description.trim() === '') {
    errors.push('Title description after `: ` must not be empty.');
  }
  return errors;
}

function fenceMarker(line, open) {
  const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!m) return null;
  const [, marker, rest] = m;
  if (open === null) {
    return marker[0] === '`' && rest.includes('`') ? null : marker;
  }
  return marker[0] === open[0] &&
    marker.length >= open.length &&
    rest.trim() === ''
    ? marker
    : null;
}

// Accepts manual H2 headings and the H1 headings emitted by no-mistakes.
function splitSections(body) {
  const lines = (body ?? '').replace(/\r\n?/g, '\n').split('\n');
  const sections = [];
  let current = null;
  let fence = null;
  for (const line of lines) {
    const marker = fenceMarker(line, fence);
    if (marker !== null) {
      fence = fence === null ? marker : null;
    }
    const heading =
      fence === null && marker === null
        ? /^ {0,3}#{1,2}[ \t]+(.*?)[ \t#]*$/.exec(line)
        : null;
    if (heading) {
      current = { name: heading[1].trim(), lines: [] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return sections;
}

function hasFencedCodeBlock(lines) {
  let open = null;
  for (const line of lines) {
    const marker = fenceMarker(line, open);
    if (marker === null) continue;
    if (open !== null) return true;
    open = marker;
  }
  return false;
}

export function checkBody(body) {
  const errors = [];
  const sections = splitSections(body);
  const names = sections.map((s) => s.name.toLowerCase());
  const positions = [];
  for (const required of REQUIRED_SECTIONS) {
    const index = names.indexOf(required.toLowerCase());
    if (index === -1) {
      errors.push(`Missing \`## ${required}\` heading.`);
      positions.push(null);
      continue;
    }
    positions.push(index);
    const section = sections[index];
    if (section.lines.every((l) => l.trim() === '')) {
      errors.push(`\`## ${required}\` section is empty.`);
    } else if (
      required === 'User impact' &&
      !hasFencedCodeBlock(section.lines)
    ) {
      errors.push('`## User impact` section must contain a fenced code block.');
    }
  }
  const found = positions
    .map((p, i) => ({ p, name: REQUIRED_SECTIONS[i] }))
    .filter((x) => x.p !== null);
  for (let i = 1; i < found.length; i++) {
    if (found[i].p < found[i - 1].p) {
      errors.push(
        `\`## ${found[i].name}\` must come after \`## ${found[i - 1].name}\`.`,
      );
    }
  }
  return errors;
}

export function checkPullRequest({ title, body, author }) {
  if (EXEMPT_AUTHORS.includes(author)) {
    return { skipped: `author ${author} is exempt`, errors: [] };
  }
  const errors = [...checkTitle(title), ...checkBody(body)];
  const refs = [...new Set((body ?? '').match(SERVER_REFERENCE) ?? [])];
  if (refs.length) {
    errors.push(
      `Description references server internals (${refs.join(', ')}). Describe the API behavior callers observe.`,
    );
  }
  return { skipped: null, errors };
}

function main() {
  const event = process.env.GITHUB_EVENT_PATH;
  const pr = event
    ? JSON.parse(readFileSync(event, 'utf8')).pull_request
    : null;
  const result = checkPullRequest({
    title: pr?.title ?? process.env.PR_TITLE,
    body: pr?.body ?? process.env.PR_BODY,
    author: pr?.user?.login ?? process.env.PR_AUTHOR,
  });
  if (result.skipped) {
    console.log(`Skipping PR format check: ${result.skipped}.`);
    return;
  }
  if (result.errors.length === 0) {
    console.log('PR title and description match the expected format.');
    return;
  }
  for (const error of result.errors) {
    console.log(`::error::${error}`);
  }
  console.log(`::error::${FORMAT_POINTER}`);
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
