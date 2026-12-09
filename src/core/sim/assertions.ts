import type { LogicValue } from '../types';

export interface EvalContext {
  signals: Record<string, LogicValue>;
  buses: Record<string, number | null>;
}

type AToken =
  | { kind: 'IDENT'; text: string }
  | { kind: 'NUM'; value: number }
  | { kind: 'OP'; text: string }
  | { kind: 'LPAREN' }
  | { kind: 'RPAREN' }
  | { kind: 'EOF' };

function tokenizeAssertion(expr: string): AToken[] {
  const tokens: AToken[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === '&&' || two === '||' || two === '==' || two === '!=' || two === '<=' || two === '>=') {
      tokens.push({ kind: 'OP', text: two });
      i += 2;
      continue;
    }
    if (ch === '!' || ch === '<' || ch === '>') {
      tokens.push({ kind: 'OP', text: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'LPAREN' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'RPAREN' });
      i++;
      continue;
    }
    if (expr.slice(i, i + 3).toLowerCase() === "'h'") {
      i += 3;
      let hex = '';
      while (i < expr.length && /[0-9a-fA-F]/.test(expr[i])) {
        hex += expr[i++];
      }
      tokens.push({ kind: 'NUM', value: hex ? parseInt(hex, 16) : 0 });
      continue;
    }
    if (expr.slice(i, i + 3).toLowerCase() === "'b'") {
      i += 3;
      let bin = '';
      while (i < expr.length && /[01]/.test(expr[i])) {
        bin += expr[i++];
      }
      tokens.push({ kind: 'NUM', value: bin ? parseInt(bin, 2) : 0 });
      continue;
    }
    if (expr.slice(i, i + 2).toLowerCase() === '0x') {
      i += 2;
      let hex = '';
      while (i < expr.length && /[0-9a-fA-F]/.test(expr[i])) {
        hex += expr[i++];
      }
      tokens.push({ kind: 'NUM', value: hex ? parseInt(hex, 16) : 0 });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let num = '';
      while (i < expr.length && /[0-9]/.test(expr[i])) {
        num += expr[i++];
      }
      tokens.push({ kind: 'NUM', value: parseInt(num, 10) });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let id = '';
      while (i < expr.length && /[A-Za-z0-9_:]/.test(expr[i])) {
        id += expr[i++];
      }
      tokens.push({ kind: 'IDENT', text: id });
      continue;
    }
    i++;
  }
  tokens.push({ kind: 'EOF' });
  return tokens;
}

/**
 * Evaluates a boolean assertion / breakpoint expression against current simulation signals and buses.
 * Returns { ok: boolean, unknown: boolean, error?: string }.
 */
export function evaluateAssertionExpression(
  expr: string,
  ctx: EvalContext
): { result: boolean; indeterminate: boolean; error?: string } {
  const tokens = tokenizeAssertion(expr);
  let pos = 0;
  let indeterminate = false;

  const peek = () => tokens[Math.min(pos, tokens.length - 1)];
  const advance = () => tokens[Math.min(pos++, tokens.length - 1)];

  const parseValue = (): number | null => {
    const t = peek();
    if (t.kind === 'NUM') {
      advance();
      return t.value;
    }
    if (t.kind === 'IDENT') {
      advance();
      if (t.text in ctx.buses) {
        const b = ctx.buses[t.text];
        if (b === null) {
          indeterminate = true;
          return null;
        }
        return b;
      }
      const sigVal = ctx.signals[t.text];
      if (sigVal === '1') return 1;
      if (sigVal === '0') return 0;
      indeterminate = true;
      return null;
    }
    if (t.kind === 'LPAREN') {
      advance();
      const v = parseOr();
      if (peek().kind === 'RPAREN') advance();
      return v ? 1 : 0;
    }
    return null;
  };

  const parseNot = (): number | null => {
    const t = peek();
    if (t.kind === 'OP' && t.text === '!') {
      advance();
      const v = parseNot();
      if (v === null) return null;
      return v === 0 ? 1 : 0;
    }
    return parseValue();
  };

  const parseCompare = (): number | null => {
    const left = parseNot();
    const t = peek();
    if (
      t.kind === 'OP' &&
      (t.text === '==' || t.text === '!=' || t.text === '<' || t.text === '>' || t.text === '<=' || t.text === '>=')
    ) {
      advance();
      const right = parseNot();
      if (left === null || right === null) return null;
      switch (t.text) {
        case '==':
          return left === right ? 1 : 0;
        case '!=':
          return left !== right ? 1 : 0;
        case '<':
          return left < right ? 1 : 0;
        case '>':
          return left > right ? 1 : 0;
        case '<=':
          return left <= right ? 1 : 0;
        case '>=':
          return left >= right ? 1 : 0;
      }
    }
    return left;
  };

  const parseAnd = (): boolean => {
    let left = Boolean(parseCompare() ?? 0);
    while (true) {
      const t = peek();
      if (t.kind === 'OP' && t.text === '&&') {
        advance();
        const right = Boolean(parseCompare() ?? 0);
        left = left && right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseOr = (): boolean => {
    let left = parseAnd();
    while (true) {
      const t = peek();
      if (t.kind === 'OP' && t.text === '||') {
        advance();
        const right = parseAnd();
        left = left || right;
      } else {
        break;
      }
    }
    return left;
  };

  try {
    const res = parseOr();
    return { result: res, indeterminate };
  } catch (err) {
    return {
      result: false,
      indeterminate: true,
      error: err instanceof Error ? err.message : 'Chyba vyhodnocení výrazu',
    };
  }
}
