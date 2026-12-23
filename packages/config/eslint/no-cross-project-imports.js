// Regla: un proyecto no importa código de otro proyecto (constitución, principio III).
// - Las rutas relativas no pueden salir de la carpeta del proyecto.
// - Los paquetes "@spaceglobal/*" solo se importan si viven en packages/ (nunca una app o servicio).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const SCOPE = '@spaceglobal/';

/** Busca la raíz del proyecto (carpeta con package.json dentro de apps/, packages/ o tests/). */
function findProjectRoot(filename) {
  let dir = path.dirname(path.resolve(filename));
  while (true) {
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    const group = path.basename(parent);
    if (['apps', 'packages', 'tests'].includes(group) && existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
    dir = parent;
  }
}

/** Nombres de los paquetes compartidos que sí se pueden importar. */
function sharedPackageNames(workspaceRoot) {
  const dir = path.join(workspaceRoot, 'packages');
  if (!existsSync(dir)) return new Set();
  const names = new Set();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const pkg = path.join(dir, entry.name, 'package.json');
    if (entry.isDirectory() && existsSync(pkg)) {
      names.add(JSON.parse(readFileSync(pkg, 'utf8')).name);
    }
  }
  return names;
}

/** @type {import('eslint').Rule.RuleModule} */
export const noCrossProjectImports = {
  meta: {
    type: 'problem',
    docs: { description: 'Prohíbe importar código de otra aplicación o servicio' },
    schema: [],
    messages: {
      relative:
        'La ruta "{{source}}" sale del proyecto. Un servicio solo puede importar de packages/, y por su nombre de paquete.',
      app: '"{{source}}" es otra aplicación o servicio. Solo se pueden importar paquetes de packages/.',
    },
  },
  create(context) {
    const projectRoot = findProjectRoot(context.filename);
    if (!projectRoot) return {};
    const workspaceRoot = path.dirname(path.dirname(projectRoot));
    const shared = sharedPackageNames(workspaceRoot);

    function check(node, source) {
      if (typeof source !== 'string') return;
      if (source.startsWith('.')) {
        const target = path.resolve(path.dirname(context.filename), source);
        const rel = path.relative(projectRoot, target);
        if (rel.startsWith('..') || path.isAbsolute(rel)) {
          context.report({ node, messageId: 'relative', data: { source } });
        }
        return;
      }
      if (source.startsWith(SCOPE)) {
        const pkgName = source.split('/').slice(0, 2).join('/');
        if (!shared.has(pkgName)) {
          context.report({ node, messageId: 'app', data: { source } });
        }
      }
    }

    const fromSource = (node) => {
      if (node.source) check(node.source, node.source.value);
    };
    return {
      ImportDeclaration: fromSource,
      ExportNamedDeclaration: fromSource,
      ExportAllDeclaration: fromSource,
      ImportExpression(node) {
        if (node.source.type === 'Literal') check(node.source, node.source.value);
      },
    };
  },
};
