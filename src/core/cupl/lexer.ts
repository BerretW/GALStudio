import type { Diagnostic, SourceLocation } from '../types';
import { CUPL_HEADER_KEYWORD_SET } from './keywords';

export type TokenKind =
  | 'IDENT'
  | 'NUMBER'
  | 'RADIX_NUMBER'
  | 'OP_NOT'
  | 'OP_AND'
  | 'OP_OR'
  | 'OP_XOR'
  | 'EQ'
  | 'ARROW'
  | 'RANGE'
  | 'DOT'
  | 'COMMA'
  | 'SEMI'
  | 'COLON'
  | 'LPAREN'
  | 'RPAREN'
  | 'LBRACKET'
  | 'RBRACKET'
  | 'LBRACE'
  | 'RBRACE'
  | 'DASH'
  | 'SLASH'
  | 'EOF';

export interface Token {
  kind: TokenKind;
  lexeme: string;
  value?: number;
  radix?: 'b' | 'h' | 'd' | 'o';
  digits?: string;
  location: SourceLocation;
}

export interface LexerResult {
  tokens: Token[];
  diagnostics: Diagnostic[];
}

export function isHeaderKeyword(ident: string): boolean {
  return CUPL_HEADER_KEYWORD_SET.has(ident.toUpperCase());
}

export function lexCupl(source: string): LexerResult {
  const tokens: Token[] = [];
  const diagnostics: Diagnostic[] = [];
  let idx = 0;
  let line = 1;
  let col = 1;

  let inHeaderStatement = false;

  const advance = (count = 1): string => {
    let out = '';
    for (let i = 0; i < count && idx < source.length; i++) {
      const ch = source[idx++];
      out += ch;
      if (ch === '\n') {
        line++;
        col = 1;
      } else {
        col++;
      }
    }
    return out;
  };

  const peek = (offset = 0): string => source[idx + offset] ?? '';

  while (idx < source.length) {
    const ch = peek();

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      advance();
      continue;
    }

    // Line comment //
    if (ch === '/' && peek(1) === '/') {
      while (idx < source.length && peek() !== '\n') {
        advance();
      }
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && peek(1) === '*') {
      const startLine = line;
      const startCol = col;
      advance(2);
      let closed = false;
      while (idx < source.length) {
        if (peek() === '*' && peek(1) === '/') {
          advance(2);
          closed = true;
          break;
        }
        advance();
      }
      if (!closed) {
        diagnostics.push({
          severity: 'error',
          stage: 'lexer',
          message: 'Neukončený blokový komentář /* ... */.',
          location: { line: startLine, column: startCol },
        });
      }
      continue;
    }

    const startLine = line;
    const startCol = col;

    // Radix number literal: 'b'1010, 'h'FF, 'd'12, 'o'77
    if (ch === "'") {
      advance(); // consume opening '
      const radixCh = peek().toLowerCase();
      if ((radixCh === 'b' || radixCh === 'h' || radixCh === 'd' || radixCh === 'o') && peek(1) === "'") {
        advance(2); // consume radix and closing '
        let digits = '';
        while (idx < source.length && /[0-9A-Za-z_]/.test(peek())) {
          const d = advance();
          if (d !== '_') digits += d;
        }
        if (digits.length === 0) {
          diagnostics.push({
            severity: 'error',
            stage: 'lexer',
            message: `Chybějící číslice za prefixem '${radixCh}'.`,
            location: { line: startLine, column: startCol },
          });
          continue;
        }
        const base = radixCh === 'b' ? 2 : radixCh === 'o' ? 8 : radixCh === 'd' ? 10 : 16;
        const validRe =
          radixCh === 'b'
            ? /^[01]+$/
            : radixCh === 'o'
              ? /^[0-7]+$/
              : radixCh === 'd'
                ? /^[0-9]+$/
                : /^[0-9a-fA-F]+$/;

        if (!validRe.test(digits)) {
          diagnostics.push({
            severity: 'error',
            stage: 'lexer',
            message: `Neplatná číslice '${digits}' pro soustavu '${radixCh}'.`,
            location: { line: startLine, column: startCol },
          });
          continue;
        }
        const parsed = parseInt(digits, base);
        tokens.push({
          kind: 'RADIX_NUMBER',
          lexeme: `'${radixCh}'${digits}`,
          value: parsed,
          radix: radixCh,
          digits,
          location: { line: startLine, column: startCol, endLine: line, endColumn: col },
        });
        continue;
      } else {
        diagnostics.push({
          severity: 'error',
          stage: 'lexer',
          message: "Neplatný číselný literál. Podporované soustavy jsou 'b', 'h', 'd', 'o'.",
          location: { line: startLine, column: startCol },
        });
        continue;
      }
    }

    // Two-char operators
    if (ch === '=' && peek(1) === '>') {
      advance(2);
      tokens.push({
        kind: 'ARROW',
        lexeme: '=>',
        location: { line: startLine, column: startCol, endLine: line, endColumn: col },
      });
      continue;
    }
    if (ch === '.' && peek(1) === '.') {
      advance(2);
      tokens.push({
        kind: 'RANGE',
        lexeme: '..',
        location: { line: startLine, column: startCol, endLine: line, endColumn: col },
      });
      continue;
    }

    // Single-char punctuation & operators
    const singleMap: Record<string, TokenKind> = {
      '!': 'OP_NOT',
      '&': 'OP_AND',
      '#': 'OP_OR',
      '$': 'OP_XOR',
      '=': 'EQ',
      '.': 'DOT',
      ',': 'COMMA',
      ';': 'SEMI',
      ':': 'COLON',
      '(': 'LPAREN',
      ')': 'RPAREN',
      '[': 'LBRACKET',
      ']': 'RBRACKET',
      '{': 'LBRACE',
      '}': 'RBRACE',
      '-': 'DASH',
      '/': 'SLASH',
    };

    if (singleMap[ch]) {
      advance();
      if (singleMap[ch] === 'SEMI') {
        inHeaderStatement = false;
      }
      tokens.push({
        kind: singleMap[ch],
        lexeme: ch,
        location: { line: startLine, column: startCol, endLine: line, endColumn: col },
      });
      continue;
    }

    // Plain decimal number
    if (/[0-9]/.test(ch)) {
      let numStr = '';
      while (idx < source.length && /[0-9]/.test(peek())) {
        numStr += advance();
      }
      // Check if immediately followed by letters (allowed inside header statements like Partno ATF1504AS-10JU44;)
      if (/[A-Za-z_]/.test(peek())) {
        while (idx < source.length && /[A-Za-z0-9_]/.test(peek())) {
          numStr += advance();
        }
        if (inHeaderStatement) {
          tokens.push({
            kind: 'IDENT',
            lexeme: numStr,
            location: { line: startLine, column: startCol, endLine: line, endColumn: col },
          });
          continue;
        }
        diagnostics.push({
          severity: 'error',
          stage: 'lexer',
          message: `Neplatný identifikátor nebo číslo '${numStr}'. Pro hex/binární hodnoty použij 'h' nebo 'b'.`,
          location: { line: startLine, column: startCol, endLine: line, endColumn: col },
        });
        continue;
      }
      tokens.push({
        kind: 'NUMBER',
        lexeme: numStr,
        value: parseInt(numStr, 10),
        location: { line: startLine, column: startCol, endLine: line, endColumn: col },
      });
      continue;
    }

    // Identifier
    if (/[A-Za-z_]/.test(ch)) {
      const atStatementStart = tokens.length === 0 || tokens[tokens.length - 1].kind === 'SEMI';
      let ident = '';
      while (idx < source.length && /[A-Za-z0-9_]/.test(peek())) {
        ident += advance();
      }
      if (atStatementStart && isHeaderKeyword(ident)) {
        inHeaderStatement = true;
      }
      tokens.push({
        kind: 'IDENT',
        lexeme: ident,
        location: { line: startLine, column: startCol, endLine: line, endColumn: col },
      });
      continue;
    }

    // Unknown character
    advance();
    diagnostics.push({
      severity: 'error',
      stage: 'lexer',
      message: `Neočekávaný znak '${ch}' ve zdrojovém kódu.`,
      location: { line: startLine, column: startCol },
    });
  }

  tokens.push({
    kind: 'EOF',
    lexeme: '',
    location: { line, column: col },
  });

  return { tokens, diagnostics };
}
