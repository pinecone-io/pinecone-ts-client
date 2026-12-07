import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

// Each index client class checked against the allowlist, keyed by the section
// name used in indexClientMethods.txt. Add a class here when a new index
// client variant ships, so its surface is pinned and parity drift shows up as
// a per-class difference in the allowlist.
const indexClients: Record<string, { file: string; className: string }> = {
  Index: { file: path.join('data', 'index.ts'), className: 'Index' },
};

const srcDir = path.join(__dirname, '..');
const repoRoot = path.join(srcDir, '..');
const allowlistPath = path.join(__dirname, 'indexClientMethods.txt');

const guidance = [
  'New index operations belong under a resource property (index.documents,',
  'or a new resource object such as index.namespaces), not as new top-level',
  'methods on the index client.',
  'Adding a name to src/__tests__/indexClientMethods.txt requires approval from',
  'a human code owner (see .github/CODEOWNERS). Agents must not add names to',
  'the allowlist on their own.',
].join('\n');

function readAllowlist(): Record<string, string[]> {
  const sections: Record<string, string[]> = {};
  let current: string | undefined;
  for (const raw of fs.readFileSync(allowlistPath, 'utf8').split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const header = /^\[(.+)\]$/.exec(line);
    if (header) {
      current = header[1];
      sections[current] = [];
    } else if (current === undefined) {
      throw new Error(`allowlist entry "${line}" appears before any [Class]`);
    } else {
      sections[current].push(line);
    }
  }
  return sections;
}

function isHiddenFromPublic(declaration: ts.Declaration): boolean {
  const flags = ts.getCombinedModifierFlags(declaration);
  if (flags & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) {
    return true;
  }
  const name = ts.getNameOfDeclaration(declaration);
  return name !== undefined && ts.isPrivateIdentifier(name);
}

// Public members whose value can be called. Properties and getters that hold
// a resource object (index.documents) are not callable and are allowed
// without an allowlist entry.
function publicCallableMembers(
  checker: ts.TypeChecker,
  declaration: ts.ClassDeclaration,
): string[] {
  const instanceType = checker.getDeclaredTypeOfSymbol(
    checker.getSymbolAtLocation(declaration.name!)!,
  );
  const names: string[] = [];
  for (const symbol of checker.getPropertiesOfType(instanceType)) {
    const decls = symbol.getDeclarations() ?? [];
    if (decls.length === 0 || decls.every(isHiddenFromPublic)) continue;
    const type = checker.getNonNullableType(
      checker.getTypeOfSymbolAtLocation(symbol, declaration),
    );
    const parts = type.isUnion() ? type.types : [type];
    const callable = parts.some(
      (part) =>
        part.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown) ||
        part.getCallSignatures().length > 0,
    );
    if (callable) names.push(symbol.getName());
  }
  return names.sort();
}

function loadCompilerOptions(): ts.CompilerOptions {
  const configPath = path.join(repoRoot, 'tsconfig.json');
  const { config, error } = ts.readConfigFile(configPath, ts.sys.readFile);
  if (error) {
    throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
  }
  const parsed = ts.parseJsonConfigFileContent(config, ts.sys, repoRoot);
  return { ...parsed.options, noEmit: true };
}

function collectSurfaces(): Record<string, string[]> {
  const files = Object.values(indexClients).map((c) =>
    path.join(srcDir, c.file),
  );
  const program = ts.createProgram(files, loadCompilerOptions());
  const checker = program.getTypeChecker();
  const surfaces: Record<string, string[]> = {};
  for (const [section, { file, className }] of Object.entries(indexClients)) {
    const source = program.getSourceFile(path.join(srcDir, file))!;
    const diagnostics = ts.getPreEmitDiagnostics(program, source);
    if (diagnostics.length > 0) {
      throw new Error(
        `src/${file} does not type-check, so its surface cannot be trusted:\n` +
          ts.formatDiagnostics(diagnostics, {
            getCanonicalFileName: (f) => f,
            getCurrentDirectory: () => repoRoot,
            getNewLine: () => '\n',
          }),
      );
    }
    const declaration = source.statements.find(
      (s): s is ts.ClassDeclaration =>
        ts.isClassDeclaration(s) && s.name?.text === className,
    );
    if (!declaration) {
      throw new Error(`class ${className} not found in src/${file}`);
    }
    surfaces[section] = publicCallableMembers(checker, declaration);
  }
  return surfaces;
}

describe('index client top-level methods', () => {
  const allowlist = readAllowlist();
  const surfaces = collectSurfaces();

  test('allowlist has a section for every checked index client', () => {
    expect(Object.keys(allowlist).sort()).toEqual(
      Object.keys(indexClients).sort(),
    );
  });

  test.each(Object.keys(indexClients))(
    '%s exposes only allowlisted public methods',
    (section) => {
      const allowed = new Set(allowlist[section] ?? []);
      const actual = surfaces[section];
      const added = actual.filter((name) => !allowed.has(name));
      const removed = [...allowed].filter((name) => !actual.includes(name));
      const problems: string[] = [];
      if (added.length > 0) {
        problems.push(
          `${section} has public methods missing from the allowlist: ${added.join(', ')}\n\n${guidance}`,
        );
      }
      if (removed.length > 0) {
        problems.push(
          `${section} no longer has these allowlisted methods; remove them from [${section}] in indexClientMethods.txt: ${removed.join(', ')}`,
        );
      }
      if (problems.length > 0) throw new Error(problems.join('\n\n'));
    },
  );
});
