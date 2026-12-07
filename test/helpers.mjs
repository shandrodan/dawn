// Small helpers shared by the tests: load a src/*.ts module by transpiling it, and drive the app in mockbar.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Loads a src module as CommonJS, the way quake-pulse's tests do: no build step, no bundler. */
export function loadModule(name) {
  const file = path.join(APP_DIR, "src", name);
  const src = fs.readFileSync(file, "utf8");
  const js = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  const requireShim = (spec) => {
    const dep = spec.replace(/^\.\//, "").replace(/\.ts$/, ".ts");
    return loadModule(dep);
  };
  new Function("exports", "module", "require", js)(exports, { exports }, requireShim);
  return exports;
}

/** mockbar rebuilds without --bundle, so bundle once into dist/ and load it as it is. */
export function prebuild() {
  execFileSync(path.join(APP_DIR, "node_modules", ".bin", "busy-cli"), ["build", "--bundle", "--emit", "dir"], {
    cwd: APP_DIR,
    stdio: "pipe",
  });
}
