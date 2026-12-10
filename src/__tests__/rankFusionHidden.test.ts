import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

// Rank fusion is not part of this release, but the generated clients still
// model it. Swapping a hand-written public type back for a generated one would
// put fusion in editor hovers, the published declarations, and the rendered
// reference, so this walks every type reachable from the entry point.
const mentionsFusion = /fusion|\brrf\b|reciprocal rank/i;

const repoRoot = path.join(__dirname, '..', '..');
const entryPoint = path.join(repoRoot, 'src', 'index.ts');

const isInternal = (declaration: ts.Declaration) =>
  ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === 'internal');

const isHiddenMember = (declaration: ts.Declaration) =>
  isInternal(declaration) ||
  (ts.getCombinedModifierFlags(declaration) &
    (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !==
    0;

const isFromLibrary = (symbol: ts.Symbol) =>
  (symbol.declarations ?? []).some((declaration) =>
    declaration.getSourceFile().fileName.includes('/node_modules/'),
  );

const findPublicFusionMentions = (): string[] => {
  const program = ts.createProgram([entryPoint], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    types: ['node'],
    strict: true,
    esModuleInterop: true,
    resolveJsonModule: true,
    skipLibCheck: true,
    noEmit: true,
  });
  const checker = program.getTypeChecker();
  const entry = checker.getSymbolAtLocation(
    program.getSourceFile(entryPoint)!,
  )!;

  const seenSymbols = new Set<ts.Symbol>();
  const seenTypes = new Set<ts.Type>();
  const pending: Array<[ts.Type, string]> = [];
  const mentions = new Set<string>();

  const visitSymbol = (symbol: ts.Symbol | undefined, route: string) => {
    if (!symbol || seenSymbols.has(symbol) || isFromLibrary(symbol)) {
      return;
    }
    seenSymbols.add(symbol);
    const declarations = symbol.declarations ?? [];
    if (declarations.length > 0 && declarations.every(isHiddenMember)) {
      return;
    }
    const docs = declarations.flatMap((declaration) =>
      ts
        .getJSDocCommentsAndTags(declaration)
        .map((node) => node.getText(declaration.getSourceFile())),
    );
    if ([symbol.getName(), ...docs].some((text) => mentionsFusion.test(text))) {
      const file = path.relative(
        repoRoot,
        declarations[0].getSourceFile().fileName,
      );
      mentions.add(`${route} (declared in ${file})`);
    }
    for (const declaration of declarations) {
      if (
        ts.isInterfaceDeclaration(declaration) ||
        ts.isClassDeclaration(declaration) ||
        ts.isTypeAliasDeclaration(declaration) ||
        ts.isEnumDeclaration(declaration)
      ) {
        pending.push([checker.getDeclaredTypeOfSymbol(symbol), route]);
      }
      pending.push([
        checker.getTypeOfSymbolAtLocation(symbol, declaration),
        route,
      ]);
    }
  };

  const visitType = (type: ts.Type, route: string) => {
    if (seenTypes.has(type)) {
      return;
    }
    seenTypes.add(type);
    visitSymbol(type.aliasSymbol, route);
    visitSymbol(type.getSymbol(), route);
    for (const argument of type.aliasTypeArguments ?? []) {
      pending.push([argument, route]);
    }
    if (type.isUnionOrIntersection()) {
      for (const member of type.types) {
        pending.push([member, route]);
      }
    }
    if (!(type.flags & ts.TypeFlags.Object)) {
      return;
    }
    const objectType = type as ts.ObjectType;
    if (objectType.objectFlags & ts.ObjectFlags.Reference) {
      for (const argument of checker.getTypeArguments(
        objectType as ts.TypeReference,
      )) {
        pending.push([argument, route]);
      }
    }
    const symbol = type.getSymbol();
    if (symbol && isFromLibrary(symbol)) {
      return;
    }
    for (const property of checker.getPropertiesOfType(type)) {
      visitSymbol(property, `${route}.${property.getName()}`);
    }
    for (const kind of [ts.SignatureKind.Call, ts.SignatureKind.Construct]) {
      for (const signature of checker.getSignaturesOfType(type, kind)) {
        if (signature.declaration && isInternal(signature.declaration)) {
          continue;
        }
        for (const parameter of signature.getParameters()) {
          visitSymbol(parameter, `${route}(${parameter.getName()})`);
        }
        pending.push([checker.getReturnTypeOfSignature(signature), route]);
      }
    }
    for (const index of checker.getIndexInfosOfType(type)) {
      pending.push([index.type, `${route}[]`]);
    }
    if (
      objectType.objectFlags &
      (ts.ObjectFlags.Class | ts.ObjectFlags.Interface)
    ) {
      for (const base of checker.getBaseTypes(type as ts.InterfaceType)) {
        pending.push([base, route]);
      }
    }
  };

  for (const exported of checker.getExportsOfModule(entry)) {
    const target =
      exported.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(exported)
        : exported;
    visitSymbol(target, exported.getName());
  }
  while (pending.length > 0) {
    const [type, route] = pending.shift()!;
    visitType(type, route);
  }
  return [...mentions].sort();
};

const markdownFiles = (directory: string): string[] =>
  fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return markdownFiles(fullPath);
    }
    return entry.name.endsWith('.md') ? [fullPath] : [];
  });

describe('rank fusion stays out of the public surface', () => {
  test('no type reachable from the package entry point mentions it', () => {
    expect(findPublicFusionMentions()).toEqual([]);
  });

  test('README, migration notes, and guides do not mention it', () => {
    const documents = [
      path.join(repoRoot, 'README.md'),
      path.join(repoRoot, 'MIGRATION.md'),
      ...markdownFiles(path.join(repoRoot, 'guides')),
    ].filter((file) => fs.existsSync(file));
    const mentions = documents
      .filter((file) => mentionsFusion.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(repoRoot, file));
    expect(mentions).toEqual([]);
  });
});
