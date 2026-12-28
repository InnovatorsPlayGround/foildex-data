// Reads TCGdex's TypeScript data files as *data*. We parse them and evaluate
// literal nodes only, so nothing in a third-party file is ever executed.
import { readFileSync } from 'node:fs';
import { parseSync } from 'oxc-parser';

type Node = any;

export const REF = Symbol('ref');

function literal(node: Node, file: string): any {
  switch (node.type) {
    case 'Literal':
      return node.value;
    case 'TemplateLiteral':
      if (node.expressions.length) throw new Error(`${file}: template with expressions`);
      return node.quasis[0].value.cooked;
    case 'UnaryExpression':
      if (node.operator === '-') return -literal(node.argument, file);
      if (node.operator === '+') return +literal(node.argument, file);
      throw new Error(`${file}: unary ${node.operator}`);
    case 'BinaryExpression': {
      if (node.operator !== '+') throw new Error(`${file}: operator ${node.operator}`);
      return literal(node.left, file) + literal(node.right, file); // "long " + "text"
    }
    case 'ArrayExpression':
      return node.elements.filter(Boolean).map((e: Node) => literal(e, file));
    case 'ObjectExpression': {
      const out: Record<string, any> = {};
      for (const p of node.properties) {
        if (p.type !== 'Property' || p.computed) throw new Error(`${file}: unsupported property`);
        const key = p.key.type === 'Identifier' ? p.key.name : String(p.key.value);
        out[key] = literal(p.value, file);
      }
      return out;
    }
    case 'Identifier':
      if (node.name === 'undefined') return undefined;
      return { [REF]: node.name }; // e.g. `set: Set` or `serie: serie`
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
    case 'TSNonNullExpression':
    case 'ParenthesizedExpression':
      return literal(node.expression, file);
    default:
      throw new Error(`${file}: unsupported node ${node.type}`);
  }
}

/** The object literal a TCGdex file exports by default. */
export function readDataFile(file: string): any {
  const { program, errors } = parseSync(file, readFileSync(file, 'utf8'));
  if (errors.length) throw new Error(`${file}: ${errors[0].message}`);
  const consts = new Map<string, Node>();
  let exported: Node | null = null;
  for (const stmt of program.body as Node[]) {
    if (stmt.type === 'VariableDeclaration') {
      for (const d of stmt.declarations) if (d.id?.name && d.init) consts.set(d.id.name, d.init);
    } else if (stmt.type === 'ExportDefaultDeclaration') exported = stmt.declaration;
  }
  if (!exported) throw new Error(`${file}: no default export`);
  if (exported.type === 'Identifier') exported = consts.get(exported.name);
  return literal(exported, file);
}
