import type {
  BooleanExpr,
  CuplEquation,
  CuplFieldDecl,
  CuplHeader,
  CuplNodeDecl,
  CuplPinDecl,
  CuplProgram,
  CuplTableMapping,
  Diagnostic,
  SourceLocation,
} from '../types';
import { isHeaderKeyword, lexCupl, type Token, type TokenKind } from './lexer';
import { CUPL_UNSUPPORTED_STATEMENT_SET, isReservedCuplSignalName } from './keywords';

export interface ParseResult {
  program?: CuplProgram;
  diagnostics: Diagnostic[];
}

const UNSUPPORTED_STATEMENTS = CUPL_UNSUPPORTED_STATEMENT_SET;

function splitNameWithIndex(name: string): { base: string; num: number } | null {
  const m = /^(.*?)(\d+)$/.exec(name);
  if (!m) return null;
  return { base: m[1], num: parseInt(m[2], 10) };
}

function expandNameRange(startName: string, endName: string): string[] | null {
  const a = splitNameWithIndex(startName);
  const b = splitNameWithIndex(endName);
  if (!a || !b || a.base !== b.base) return null;
  const out: string[] = [];
  const step = a.num <= b.num ? 1 : -1;
  for (let i = a.num; step > 0 ? i <= b.num : i >= b.num; i += step) {
    out.push(`${a.base}${i}`);
  }
  return out;
}

export function parseCupl(source: string): ParseResult {
  const lexed = lexCupl(source);
  const diagnostics: Diagnostic[] = [...lexed.diagnostics];
  const tokens = lexed.tokens;
  let pos = 0;

  const peek = (offset = 0): Token => tokens[Math.min(pos + offset, tokens.length - 1)];
  const advance = (): Token => tokens[Math.min(pos++, tokens.length - 1)];
  const match = (kind: TokenKind): boolean => {
    if (peek().kind === kind) {
      advance();
      return true;
    }
    return false;
  };
  const expect = (kind: TokenKind, msg: string): Token | null => {
    if (peek().kind === kind) {
      return advance();
    }
    diagnostics.push({
      severity: 'error',
      stage: 'parser',
      message: msg,
      location: peek().location,
    });
    return null;
  };

  const skipToSemi = () => {
    while (peek().kind !== 'SEMI' && peek().kind !== 'EOF') {
      advance();
    }
    if (peek().kind === 'SEMI') advance();
  };

  const header: CuplHeader = {};
  const pins: CuplPinDecl[] = [];
  const nodes: CuplNodeDecl[] = [];
  const fields: CuplFieldDecl[] = [];
  const equations: CuplEquation[] = [];
  const tables: CuplTableMapping[] = [];

  // Map of field names declared so far (used for field comparisons in expressions, e.g. ADDR:['h'8000..'h'FFFF])
  const knownFields = new Map<string, string[]>();

  const parseNumberLiteral = (): number | null => {
    const t = peek();
    if (t.kind === 'NUMBER' || t.kind === 'RADIX_NUMBER') {
      advance();
      return t.value ?? 0;
    }
    diagnostics.push({
      severity: 'error',
      stage: 'parser',
      message: `Očekávána číselná konstanta, nalezeno '${t.lexeme || 'EOF'}'.`,
      location: t.location,
    });
    return null;
  };

  const buildFieldMatchExpr = (fieldMembers: string[], val: number): BooleanExpr => {
    // CUPL FIELD=[A15, A14, ..., A0]: MSB is index 0, LSB is index length-1
    const len = fieldMembers.length;
    if (len === 0) return { type: 'const', value: 0 };
    let expr: BooleanExpr | null = null;
    for (let i = 0; i < len; i++) {
      const bitPos = len - 1 - i;
      const bit = (val >> bitPos) & 1;
      const sigExpr: BooleanExpr = { type: 'signal', name: fieldMembers[i] };
      const term: BooleanExpr = bit === 1 ? sigExpr : { type: 'not', expr: sigExpr };
      expr = expr ? { type: 'and', left: expr, right: term } : term;
    }
    return expr ?? { type: 'const', value: 1 };
  };

  const buildFieldRangeExpr = (fieldMembers: string[], lo: number, hi: number): BooleanExpr => {
    const start = Math.min(lo, hi);
    const end = Math.max(lo, hi);
    const width = fieldMembers.length;
    const maxCount = 1 << Math.min(width, 16);
    if (width > 16) {
      diagnostics.push({
        severity: 'error',
        stage: 'parser',
        message: `Rozsah pole šířky ${width} bitů překračuje maximum 16 bitů.`,
        location: peek().location,
      });
      return { type: 'const', value: 0 };
    }
    // Optimize power-of-two aligned block or enumerate if small
    if (end - start + 1 > 4096) {
      // Check aligned power-of-two blocks using prefix decomposition
      return buildRangeByPrefix(fieldMembers, start, Math.min(end, maxCount - 1));
    }
    return buildRangeByPrefix(fieldMembers, start, Math.min(end, maxCount - 1));
  };

  const buildRangeByPrefix = (fieldMembers: string[], lo: number, hi: number): BooleanExpr => {
    const width = fieldMembers.length;
    if (lo > hi) return { type: 'const', value: 0 };
    if (lo === 0 && hi === (1 << width) - 1) return { type: 'const', value: 1 };

    // Decompose [lo, hi] into aligned dyadic intervals [k * 2^b, (k+1)*2^b - 1]
    const terms: BooleanExpr[] = [];
    let cur = lo;
    while (cur <= hi) {
      let step = 1;
      while ((cur & step) === 0 && cur + (step << 1) - 1 <= hi) {
        step <<= 1;
      }
      // Number of fixed top bits
      const fixedBitsCount = width - Math.round(Math.log2(step));
      let cube: BooleanExpr | null = null;
      for (let i = 0; i < fixedBitsCount; i++) {
        const bitPos = width - 1 - i;
        const bit = (cur >> bitPos) & 1;
        const sig: BooleanExpr = { type: 'signal', name: fieldMembers[i] };
        const lit: BooleanExpr = bit === 1 ? sig : { type: 'not', expr: sig };
        cube = cube ? { type: 'and', left: cube, right: lit } : lit;
      }
      terms.push(cube ?? { type: 'const', value: 1 });
      cur += step;
    }

    return terms.reduce((acc, t) => ({ type: 'or', left: acc, right: t }));
  };

  const parsePrimary = (): BooleanExpr => {
    const t = peek();
    if (match('LPAREN')) {
      const inner = parseXor();
      expect('RPAREN', "Chybí uzavírací závorka ')'.");
      return inner;
    }
    if (t.kind === 'NUMBER' || t.kind === 'RADIX_NUMBER') {
      advance();
      const v = t.value ?? 0;
      if (v !== 0 && v !== 1) {
        diagnostics.push({
          severity: 'warning',
          stage: 'parser',
          message: `Skalární konstanta '${t.lexeme}' byla normalizována na logickou úroveň ${v ? 1 : 0}.`,
          location: t.location,
        });
      }
      return { type: 'const', value: v ? 1 : 0 };
    }
    if (t.kind === 'IDENT') {
      advance();
      // Check FIELD comparison: FIELD_NAME : val or FIELD_NAME : [lo..hi]
      if (peek().kind === 'COLON') {
        advance();
        const members = knownFields.get(t.lexeme);
        if (!members) {
          diagnostics.push({
            severity: 'error',
            stage: 'semantic',
            message: `Pole '${t.lexeme}' není deklarováno před použitím v porovnání ':'.`,
            location: t.location,
          });
          return { type: 'const', value: 0 };
        }
        if (match('LBRACKET')) {
          const items: BooleanExpr[] = [];
          do {
            const first = parseNumberLiteral();
            if (first === null) break;
            if (match('RANGE')) {
              const second = parseNumberLiteral();
              if (second === null) break;
              items.push(buildFieldRangeExpr(members, first, second));
            } else {
              items.push(buildFieldMatchExpr(members, first));
            }
          } while (match('COMMA'));
          expect('RBRACKET', "Chybí uzavírací ']' u seznamu hodnot pole.");
          if (items.length === 0) return { type: 'const', value: 0 };
          return items.reduce((a, b) => ({ type: 'or', left: a, right: b }));
        } else {
          const val = parseNumberLiteral();
          if (val === null) return { type: 'const', value: 0 };
          return buildFieldMatchExpr(members, val);
        }
      }
      return { type: 'signal', name: t.lexeme };
    }
    diagnostics.push({
      severity: 'error',
      stage: 'parser',
      message: `Neočekávaný token '${t.lexeme || 'EOF'}' v logickém výrazu.`,
      location: t.location,
    });
    if (t.kind !== 'EOF' && t.kind !== 'SEMI') advance();
    return { type: 'const', value: 0 };
  };

  const parseUnary = (): BooleanExpr => {
    if (match('OP_NOT')) {
      return { type: 'not', expr: parseUnary() };
    }
    return parsePrimary();
  };

  const parseAnd = (): BooleanExpr => {
    let left = parseUnary();
    while (match('OP_AND')) {
      const right = parseUnary();
      left = { type: 'and', left, right };
    }
    return left;
  };

  const parseOr = (): BooleanExpr => {
    let left = parseAnd();
    while (match('OP_OR')) {
      const right = parseAnd();
      left = { type: 'or', left, right };
    }
    return left;
  };

  const parseXor = (): BooleanExpr => {
    let left = parseOr();
    while (match('OP_XOR')) {
      const right = parseOr();
      left = { type: 'xor', left, right };
    }
    return left;
  };

  const parsePinListOrName = (): { names: string[]; activeLow: boolean; loc: SourceLocation } => {
    const startLoc = peek().location;
    const activeLow = match('OP_NOT');
    if (match('LBRACKET')) {
      const names: string[] = [];
      while (peek().kind !== 'RBRACKET' && peek().kind !== 'EOF') {
        const t = expect('IDENT', 'Očekáván název signálu v seznamu.');
        if (!t) break;
        if (match('RANGE')) {
          const endT = expect('IDENT', 'Očekáván koncový název rozsahu signálů.');
          if (!endT) break;
          const expanded = expandNameRange(t.lexeme, endT.lexeme);
          if (!expanded) {
            diagnostics.push({
              severity: 'error',
              stage: 'parser',
              message: `Neplatný rozsah signálů '${t.lexeme}..${endT.lexeme}'.`,
              location: t.location,
            });
          } else {
            names.push(...expanded);
          }
        } else {
          names.push(t.lexeme);
        }
        if (!match('COMMA')) break;
      }
      expect('RBRACKET', "Chybí uzavírací ']'.");
      return { names, activeLow, loc: startLoc };
    }
    const single = expect('IDENT', 'Očekáván název pinu/signálu.');
    return { names: single ? [single.lexeme] : [], activeLow, loc: startLoc };
  };

  const parsePinNumbers = (): number[] => {
    if (match('LBRACKET')) {
      const nums: number[] = [];
      while (peek().kind !== 'RBRACKET' && peek().kind !== 'EOF') {
        const n = expect('NUMBER', 'Očekáváno číslo pinu.');
        if (!n) break;
        const startNum = n.value ?? 0;
        if (match('RANGE')) {
          const endN = expect('NUMBER', 'Očekáváno koncové číslo rozsahu pinů.');
          if (!endN) break;
          const endNum = endN.value ?? 0;
          const step = startNum <= endNum ? 1 : -1;
          for (let p = startNum; step > 0 ? p <= endNum : p >= endNum; p += step) {
            nums.push(p);
          }
        } else {
          nums.push(startNum);
        }
        if (!match('COMMA')) break;
      }
      expect('RBRACKET', "Chybí uzavírací ']'.");
      return nums;
    }
    const n = expect('NUMBER', 'Očekáváno číslo pinu.');
    return n ? [n.value ?? 0] : [];
  };

  while (peek().kind !== 'EOF') {
    const t = peek();

    if (t.kind === 'SEMI') {
      advance();
      continue;
    }

    if (t.kind === 'IDENT') {
      const upper = t.lexeme.toUpperCase();

      // Header statements
      if (isHeaderKeyword(t.lexeme)) {
        advance();
        const parts: string[] = [];
        while (peek().kind !== 'SEMI' && peek().kind !== 'EOF') {
          parts.push(advance().lexeme);
        }
        expect('SEMI', `Chybí ';' za hlavičkou ${t.lexeme}.`);
        const val = parts.join(' ').trim();
        const key = upper.toLowerCase() as keyof CuplHeader;
        header[key] = val;
        continue;
      }

      // Unsupported constructs explicitly rejected
      if (UNSUPPORTED_STATEMENTS.has(upper)) {
        advance();
        diagnostics.push({
          severity: 'error',
          stage: 'parser',
          message: `Nepodporovaná CUPL konstrukce '${t.lexeme}'. Použijte logické rovnice (.D, .T, .OE, .AR, .AP, .SP, .CK, .CE), NODE, FIELD nebo TABLE.`,
          location: t.location,
        });
        skipToSemi();
        continue;
      }

      // PIN declaration
      if (upper === 'PIN') {
        advance();
        const pinNums = parsePinNumbers();
        expect('EQ', "Očekáváno '=' v deklaraci PIN.");
        const { names, activeLow, loc } = parsePinListOrName();
        expect('SEMI', "Chybí ';' na konci deklarace PIN.");

        if (pinNums.length !== names.length && pinNums.length > 0 && names.length > 0) {
          diagnostics.push({
            severity: 'error',
            stage: 'parser',
            message: `Počet pinů (${pinNums.length}) neodpovídá počtu signálů (${names.length}).`,
            location: loc,
          });
        } else {
          for (let i = 0; i < Math.min(pinNums.length, names.length); i++) {
            if (isReservedCuplSignalName(names[i])) {
              diagnostics.push({
                severity: 'error',
                stage: 'parser',
                message: `Název '${names[i]}' je rezervované klíčové slovo jazyka CUPL a nelze jej použít jako název signálu (použijte např. 'Y', 'CLK_OUT' nebo 'Q0').`,
                location: loc,
              });
              continue;
            }
            pins.push({
              pin: pinNums[i],
              signalName: names[i],
              activeLow,
              location: loc,
            });
          }
        }
        continue;
      }

      // NODE declaration
      if (upper === 'NODE') {
        advance();
        const { names, activeLow, loc } = parsePinListOrName();
        expect('SEMI', "Chybí ';' na konci deklarace NODE.");
        for (const name of names) {
          if (isReservedCuplSignalName(name)) {
            diagnostics.push({
              severity: 'error',
              stage: 'parser',
              message: `Název '${name}' je rezervované klíčové slovo jazyka CUPL a nelze jej použít jako název NODE.`,
              location: loc,
            });
            continue;
          }
          nodes.push({ signalName: name, activeLow, location: loc });
        }
        continue;
      }

      // FIELD declaration
      if (upper === 'FIELD') {
        advance();
        const fieldName = expect('IDENT', 'Očekáván název FIELD.');
        expect('EQ', "Očekáváno '=' v deklaraci FIELD.");
        const { names, activeLow, loc } = parsePinListOrName();
        expect('SEMI', "Chybí ';' na konci deklarace FIELD.");
        if (activeLow) {
          diagnostics.push({
            severity: 'error',
            stage: 'parser',
            message: "Negace '!' u deklarace FIELD není podporována; použijte polaritu přímo u PIN.",
            location: loc,
          });
        }
        if (fieldName) {
          if (isReservedCuplSignalName(fieldName.lexeme)) {
            diagnostics.push({
              severity: 'error',
              stage: 'parser',
              message: `Název '${fieldName.lexeme}' je rezervované klíčové slovo jazyka CUPL a nelze jej použít jako název FIELD.`,
              location: fieldName.location,
            });
          } else {
            fields.push({ name: fieldName.lexeme, members: names, location: loc });
            knownFields.set(fieldName.lexeme, names);
          }
        }
        continue;
      }

      // TABLE mapping
      if (upper === 'TABLE') {
        const tableLoc = t.location;
        advance();
        const inFieldTok = expect('IDENT', 'Očekáván název vstupního pole v TABLE.');
        expect('ARROW', "Očekáváno '=>' v TABLE.");
        const outFieldTok = expect('IDENT', 'Očekáván název výstupního pole v TABLE.');
        expect('LBRACE', "Očekáváno '{' za hlavičkou TABLE.");
        const entries: Array<{ inputValue: number; outputValue: number; location: SourceLocation }> = [];
        while (peek().kind !== 'RBRACE' && peek().kind !== 'EOF') {
          const entryLoc = peek().location;
          const inVal = parseNumberLiteral();
          if (inVal === null) {
            skipToSemi();
            continue;
          }
          expect('ARROW', "Očekáváno '=>' v řádku TABLE.");
          const outVal = parseNumberLiteral();
          if (outVal === null) {
            skipToSemi();
            continue;
          }
          expect('SEMI', "Chybí ';' za řádkem TABLE.");
          entries.push({ inputValue: inVal, outputValue: outVal, location: entryLoc });
        }
        expect('RBRACE', "Chybí '}' na konci TABLE.");
        if (inFieldTok && outFieldTok) {
          tables.push({
            inputField: inFieldTok.lexeme,
            outputField: outFieldTok.lexeme,
            entries,
            location: tableLoc,
          });
        }
        continue;
      }
    }

    // Equation: [!]target[.D|.OE|.AR|.SP] = expr; OR [t1..tN][.D|.OE] = expr;
    if (t.kind === 'IDENT' || t.kind === 'OP_NOT' || t.kind === 'LBRACKET') {
      const eqLoc = t.location;
      let targetNames: string[] = [];
      let lhsNeg = false;

      if (t.kind === 'LBRACKET') {
        const list = parsePinListOrName();
        targetNames = list.names;
      } else {
        lhsNeg = match('OP_NOT');
        const targetTok = expect('IDENT', 'Očekáván cílový signál rovnice.');
        if (!targetTok) {
          skipToSemi();
          continue;
        }
        targetNames = [targetTok.lexeme];
      }

      let extension: CuplEquation['extension'];
      if (match('DOT')) {
        const extTok = expect('IDENT', "Očekávána přípona (.D, .T, .OE, .AR, .AP, .SP, .CK, .CE) za tečkou.");
        if (extTok) {
          const extUpper = extTok.lexeme.toUpperCase();
          if (
            extUpper === 'D' ||
            extUpper === 'T' ||
            extUpper === 'OE' ||
            extUpper === 'AR' ||
            extUpper === 'SP' ||
            extUpper === 'AP' ||
            extUpper === 'CK' ||
            extUpper === 'CE'
          ) {
            extension = extUpper;
          } else {
            diagnostics.push({
              severity: 'error',
              stage: 'parser',
              message: `Nepodporovaná přípona signálu '.${extTok.lexeme}'. Podporovány jsou .D, .T, .OE, .AR, .AP, .SP, .CK, .CE.`,
              location: extTok.location,
            });
          }
        }
      }
      if (!expect('EQ', `Očekáváno '=' za cílovým signálem '${targetNames[0] ?? ''}'.`)) {
        skipToSemi();
        continue;
      }
      const startTokenIndex = pos;
      let expr = parseXor();
      const endTokenIndex = pos;
      expect('SEMI', `Chybí ';' na konci rovnice pro '${targetNames[0] ?? ''}'.`);

      if (lhsNeg) {
        expr = { type: 'not', expr };
      }

      const rawExprText = tokens
        .slice(startTokenIndex, endTokenIndex)
        .map((tk) => tk.lexeme)
        .join(' ');

      for (const tgt of targetNames) {
        equations.push({
          target: tgt,
          extension,
          expr,
          rawExprText: lhsNeg ? `!(${rawExprText})` : rawExprText,
          location: eqLoc,
        });
      }
      continue;
    }

    diagnostics.push({
      severity: 'error',
      stage: 'parser',
      message: `Neočekávaný token '${t.lexeme}' na nejvyšší úrovni souboru.`,
      location: t.location,
    });
    advance();
  }

  return {
    program: { header, pins, nodes, fields, equations, tables },
    diagnostics,
  };
}
