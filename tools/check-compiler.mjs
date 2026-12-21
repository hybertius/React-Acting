// A null result in test:compiler is only worth something if the plugin actually
// ran. This transforms every fixture both ways and prints the difference, so
// "nothing changed" can be attributed to React rather than to a dead config.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import babel from "@babel/core";
import compiler from "babel-plugin-react-compiler";

const FILES = [
  "../src/fixture.tsx",
  "../src/context-rig.tsx",
  "../src/identity-rig.tsx",
  "../src/cost-rig.tsx",
  "../src/fire-rig.tsx",
  "../src/abort-rig.tsx",
  "../src/sibling-rig.tsx",
  "../src/snapshot-rig.tsx",
];

function transform(file, source, plugins) {
  const out = babel.transformSync(source, {
    filename: file,
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: ["typescript", "jsx"] },
    plugins,
  });
  if (!out?.code) throw new Error(`no output from babel for ${plugins.length} plugins`);
  return out.code;
}

const report = [];

for (const rel of FILES) {
  const file = fileURLToPath(new URL(rel, import.meta.url));
  const source = await readFile(file, "utf8");

  const plain = transform(file, source, []);
  const compiled = transform(file, source, [[compiler.default ?? compiler, { target: "19" }]]);

  const slots = (compiled.match(/= [_\w]+\(\d+\)/g) ?? []).length;
  const runtime = /from ["'](react\/compiler-runtime|react-compiler-runtime)["']/.exec(compiled)?.[1] ?? null;
  const changed = plain !== compiled;

  // Two different caches in the output. A memo_cache_sentinel block runs once and
  // is reused forever; a dependency check rebuilds when its inputs change.
  const once = (compiled.match(/Symbol\.for\("react\.memo_cache_sentinel"\)/g) ?? []).length;
  const deps = (compiled.match(/\$[\w$]*\[\d+\] !==/g) ?? []).length;

  report.push({
    file,
    changed,
    bytes: { plain: plain.length, compiled: compiled.length },
    runtimeImport: runtime,
    memoSlots: slots,
    identityCalls: (compiled.match(/\bObject\.is\(/g) ?? []).length,
    cachedOnceBlocks: once,
    dependencyChecks: deps,
  });
}

console.log(JSON.stringify(report, null, 1));

for (const { file, changed, runtimeImport } of report) {
  if (!changed) {
    console.error(`babel-plugin-react-compiler produced no output change for ${file}. The build is inert.`);
    process.exit(1);
  }

  if (!runtimeImport) {
    console.error(`Output changed but no compiler runtime import in ${file}. Check the emitted code.`);
    process.exit(1);
  }
}
