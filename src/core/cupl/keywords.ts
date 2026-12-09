export const CUPL_HEADER_KEYWORDS = [
  'NAME',
  'PARTNO',
  'DATE',
  'REV',
  'DESIGNER',
  'COMPANY',
  'ASSEMBLY',
  'LOCATION',
  'DEVICE',
] as const;

export const CUPL_DECLARATION_KEYWORDS = ['PIN', 'NODE', 'FIELD', 'TABLE'] as const;

export const CUPL_RESERVED_STATEMENT_KEYWORDS = [
  'OUT',
  'SEQUENCE',
  'PRESENT',
  'NEXT',
  'IF',
  'ELSE',
  'DEFAULT',
  'CONDITION',
  'APPEND',
  'FUNCTION',
  'MACRO',
  'MIN',
  'FORMAT',
  'JUMP',
  'RETURN',
] as const;

export const CUPL_HEADER_KEYWORD_SET = new Set<string>(CUPL_HEADER_KEYWORDS);
export const CUPL_UNSUPPORTED_STATEMENT_SET = new Set<string>(CUPL_RESERVED_STATEMENT_KEYWORDS);

export const CUPL_RESERVED_SIGNAL_NAMES = new Set<string>([
  ...CUPL_HEADER_KEYWORDS,
  ...CUPL_DECLARATION_KEYWORDS,
  ...CUPL_RESERVED_STATEMENT_KEYWORDS,
]);

export function isReservedCuplSignalName(ident: string): boolean {
  return CUPL_RESERVED_SIGNAL_NAMES.has(ident.toUpperCase());
}
