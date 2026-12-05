import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, resolve } from 'node:path';
import ts from 'typescript';

const modules = new Map();

/** Reads data from the same local TypeScript modules the browser bundles. */
export function localTypescript(path) {
  if (modules.has(path)) return modules.get(path);
  const exports = {};
  modules.set(path, exports);
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    fileName: path,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const requireExternal = createRequire(path);
  const requireLocal = (specifier) => {
    if (!specifier.startsWith('.') || extname(specifier)) return requireExternal(specifier);
    const file = resolve(dirname(path), specifier);
    return localTypescript(existsSync(file + '.ts') ? file + '.ts' : resolve(file, 'index.ts'));
  };
  try {
    new Function('exports', 'require', outputText)(exports, requireLocal);
  } catch (error) {
    modules.delete(path);
    throw error;
  }
  return exports;
}
