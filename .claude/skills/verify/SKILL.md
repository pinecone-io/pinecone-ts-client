---
name: verify
description: Prove a change to the Pinecone TypeScript SDK with the local equivalents of its CI gates, cheapest first - Prettier, ESLint, typecheck, build, targeted and full unit tests, the mocked smoke suite, documented examples, the TypeDoc build, published source map and declaration checks, the packed-package consumers, and, when the change calls for it, the lockfile and TypeScript-version checks. Use before claiming a change works, passes, is fixed, is done, or is ready for review; before committing or pushing; before opening or updating a PR; and when asked to run the tests, run CI locally, lint, or typecheck. Does not cover integration tests or anything else that calls the live Pinecone API.
---

# Verify a change

Run every command from the repo root and stop at the first failure your change caused. Report what you ran and what passed. If you skipped a step, say so and give the reason.

## Ground rules

- Never call the production Pinecone API. In the shell you verify from, unset `PINECONE_API_KEY`, `PINECONE_CLIENT_ID` and `PINECONE_CLIENT_SECRET`. Unit and smoke tests mock `fetch` and need no key.
- Don't run `test:integration:*`, `integration:setup`, `integration:teardown`, `test:integration:cleanup`, `test:external-app-local` or `repl`. They create, delete or query real resources. Integration tests run in CI only.
- Don't make a guard pass by editing its baseline. Don't add entries to `docs-examples/known-failures.json`, and don't run `jest -u` on `src/__tests__/publicContract.test.ts` unless you meant to change the public API. Say so in the PR if you did.
- Don't hand-edit `src/pinecone-generated-ts-fetch/**`. Fix the generator or the spec instead.
- Network use: `npm ci`, `scripts/setup-npm.sh` and the TS compile check (step 5) read the npm registry, and base selection uses GitHub and fetches the target commit when needed. Everything else runs offline.

## Setup (once per checkout, and after any `package.json` or lockfile change)

```bash
nvm use && bash scripts/setup-npm.sh && npm ci
npm run build
```

CI uses the Node major in `.nvmrc` and the exact npm in `packageManager`. Run `npm run build` before the unit tests, too, because some of them read `dist/`. Rebuild after every source change.

Use the current PR's target commit for scoping. For a branch without a PR, set
`VERIFY_BASE_REF` to the intended target branch. For example, use
`export VERIFY_BASE_REF=releases/2026-10` for a change targeting that release.
If the target cannot be resolved, choose it explicitly before continuing.

```bash
verify_base=$(bash .claude/skills/verify/scripts/base-commit.sh) &&
  verify_merge_base=$(git merge-base "$verify_base" HEAD) &&
  git diff --no-renames --name-only "$verify_merge_base" -- &&
  git ls-files --others --exclude-standard
```

This lists committed and local changes, including staged edits, unstaged edits,
deletions, and untracked files. Renames appear with both paths so a renamed
guide still triggers the published URL check.

## 1. Static gates (CI jobs `Linting, formatting, documentation, etc` and `Typecheck source, scripts, and consumers`)

```bash
npx prettier --check .       # fix with: npm run format
npm run lint
npm run build
npm run typecheck
```

- CI runs `npm run format` and then fails on any `git diff`, so `prettier --check .` predicts it. Prettier also formats Markdown, YAML and JSON.
- `typecheck` covers `src/` with tests, `scripts/` and the consumer fixtures. The fixtures resolve the SDK from `dist/index.d.ts`, so build first or they check stale declarations.

## 2. Targeted unit tests

```bash
npx jest src/data/__tests__/index.test.ts   # by file
npx jest src/ -t 'namespace'                # by test name
grep -rl '<module or symbol>' src --include='*.test.ts' --exclude-dir=integration
```

Tests sit in `__tests__/` beside the code they cover. Repo-wide guards (public exports, legacy surface, skip inventory, codegen fixups) live in `src/__tests__/`.

## 3. Docs (CI job `Linting, formatting, documentation, etc`)

Run these when you changed TSDoc, `README.md`, `guides/`, or public API names.

```bash
verify_base=$(bash .claude/skills/verify/scripts/base-commit.sh) &&
  npm run docs:examples &&
  DOCS_BASE_REF="$verify_base" npm run docs:build
```

- `docs:examples` compiles every `typescript` block in `README.md`, `guides/**/*.md` and TSDoc `@example` tags.
- `docs:build` runs TypeDoc, which fails on warnings in handwritten code, then checks that no published docs URL disappears. `DOCS_BASE_REF` checks the URL baseline at the exact target commit, as CI does. If it reports a new URL, run `npm run docs:links:update` and commit the result.

## 4. Full suites and package checks (CI jobs `Run unit tests`, `Smoke (mocked, no key)`, `Linting, formatting, documentation, etc`, `Edge runtime entry check`, `Package consumers`)

```bash
npm run test:unit
npm run test:smoke:mocked
npm run verify:sourcemaps
npm run verify:declarations
npm run test:edge-runtime
npm run test:compatibility
```

- The unit suite takes under a minute. It must report no failures; CI also adds `--coverage`, which has no threshold.
- Run the smoke suite whenever you touched request or response plumbing. It asserts the wire format through a mocked `fetch`.
- `verify:*` and `test:edge-runtime` read `dist/`, so rebuild after any edit since step 1. `test:compatibility` packs the SDK, which rebuilds it, and loads it from CommonJS and ESM consumers.

## 5. When the change calls for them

**Lockfile** (CI job `Validate lockfile`), when `package.json` or `package-lock.json` changed. Commit both together, made with the pinned npm:

```bash
npm ci --ignore-scripts
```

It fails if the lockfile and `package.json` disagree. CI runs it on Node 22 and 24.

**TypeScript versions** (CI job `TS compile`), when public types, exports or `tsconfig.build.json` changed. CI runs TypeScript 5.2 through latest; the oldest breaks first:

```bash
T=$(mktemp -d)/ts-compilation-test && cp -r ts-compilation-test "$T" && REPO=$PWD \
  && ( cd "$T" && npm install -q --no-audit --no-fund typescript@~5.2.0 @types/node@22 "$REPO" \
  && npm run -s build && npm run -s typecheck:default-types && npm run -s typecheck:esm )
```

It needs a fresh `npm run build`. Swap `~5.2.0` for `latest` to check the other end.
