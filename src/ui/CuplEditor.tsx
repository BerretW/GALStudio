import { useEffect, useRef, useState } from 'react';
import Editor, { loader, type OnMount } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import { BookOpen, X } from 'lucide-react';
import {
  CUPL_DECLARATION_KEYWORDS,
  CUPL_HEADER_KEYWORDS,
  CUPL_RESERVED_STATEMENT_KEYWORDS,
} from '../core/cupl/keywords';
import type { Diagnostic, DeviceId } from '../core/types';

// Configure Monaco 100% locally without CDN access
if (typeof self !== 'undefined') {
  (self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
    getWorker() {
      return new editorWorker();
    },
  };
}
loader.config({ monaco });

let cuplRegistered = false;
function ensureCuplLanguageRegistered() {
  if (cuplRegistered) return;
  cuplRegistered = true;

  const reservedStmtPattern = new RegExp(
    `\\b(${CUPL_RESERVED_STATEMENT_KEYWORDS.join('|')})\\b`,
    'i'
  );
  const headerDeclPattern = new RegExp(
    `\\b(${[...CUPL_HEADER_KEYWORDS, ...CUPL_DECLARATION_KEYWORDS].join('|')})\\b`,
    'i'
  );

  monaco.languages.register({ id: 'cupl' });
  monaco.languages.setMonarchTokensProvider('cupl', {
    ignoreCase: true,
    keywords: [...CUPL_HEADER_KEYWORDS, ...CUPL_DECLARATION_KEYWORDS],
    tokenizer: {
      root: [
        [/\/\*[\s\S]*?\*\//, 'comment'],
        [/\/\/.*$/, 'comment'],
        [/'[bhdo]'[0-9a-fA-F_]+/, 'number'],
        [/\b\d+\b/, 'number'],
        [/\.(D|T|OE|AR|AP|CK|CE|SP)\b/i, 'type'],
        [headerDeclPattern, 'keyword'],
        [reservedStmtPattern, 'reserved'],
        [/[A-Za-z_][A-Za-z0-9_]*/, 'identifier'],
        [/[=!&#$:;.,()[\]{}]/, 'delimiter'],
      ],
    },
  });

  monaco.languages.setLanguageConfiguration('cupl', {
    comments: {
      lineComment: '//',
      blockComment: ['/*', '*/'],
    },
    brackets: [
      ['(', ')'],
      ['[', ']'],
      ['{', '}'],
    ],
    autoClosingPairs: [
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '{', close: '}' },
      { open: '/*', close: '*/' },
    ],
  });

  monaco.editor.defineTheme('gal-studio-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: '38bdf8', fontStyle: 'bold' },
      { token: 'reserved', foreground: 'fb7185', fontStyle: 'bold' },
      { token: 'type', foreground: '22c55e', fontStyle: 'bold' },
      { token: 'number', foreground: 'f59e0b' },
      { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
      { token: 'identifier', foreground: 'e2e8f0' },
      { token: 'delimiter', foreground: '94a3b8' },
    ],
    colors: {
      'editor.background': '#0b0e14',
      'editor.foreground': '#e2e8f0',
      'editorLineNumber.foreground': '#475569',
      'editorLineNumber.activeForeground': '#94a3b8',
      'editor.lineHighlightBackground': '#131926',
      'editorCursor.foreground': '#22c55e',
      'editor.selectionBackground': '#1e3a5f80',
    },
  });
}

interface CuplEditorProps {
  value: string;
  onChange: (val: string) => void;
  diagnostics: Diagnostic[];
  deviceId: DeviceId;
  readOnly?: boolean;
  jumpToLocation?: { line: number; column: number; nonce: number } | null;
  onInsertTemplate?: (deviceId: DeviceId) => void;
}

export function CuplEditor({
  value,
  onChange,
  diagnostics,
  deviceId,
  readOnly = false,
  jumpToLocation,
  onInsertTemplate,
}: CuplEditorProps) {
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const completionDisposableRef = useRef<monaco.IDisposable | null>(null);
  const [showSyntaxHelp, setShowSyntaxHelp] = useState(false);

  const handleMount: OnMount = (editor) => {
    ensureCuplLanguageRegistered();
    editorRef.current = editor;
    monaco.editor.setTheme('gal-studio-dark');

    // Register dynamic completion provider reading current model symbols
    completionDisposableRef.current?.dispose();
    completionDisposableRef.current = monaco.languages.registerCompletionItemProvider('cupl', {
      provideCompletionItems: (model, position) => {
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };
        const text = model.getValue();
        const suggestions: monaco.languages.CompletionItem[] = [];
        const seen = new Set<string>();

        const kwList = [
          'Name',
          'Partno',
          'Date',
          'Rev',
          'Designer',
          'Company',
          'Device',
          'PIN',
          'NODE',
          'FIELD',
          'TABLE',
        ];
        for (const kw of kwList) {
          seen.add(kw);
          suggestions.push({
            label: kw,
            kind: monaco.languages.CompletionItemKind.Keyword,
            insertText: kw,
            range,
          });
        }

        const sigMatches = text.matchAll(/\b(?:PIN\s+(?:\[[^\]]+\]|\d+)|NODE\s+(?:\[[^\]]+\]\s*=\s*|\s*)|FIELD\s+[A-Za-z_][A-Za-z0-9_]*)\s*=?\s*!?([A-Za-z_][A-Za-z0-9_]*)/gi);
        for (const m of sigMatches) {
          const sym = m[1];
          if (sym && !seen.has(sym)) {
            seen.add(sym);
            suggestions.push({
              label: sym,
              kind: monaco.languages.CompletionItemKind.Variable,
              insertText: sym,
              range,
            });
          }
        }
        return { suggestions };
      },
    });
  };

  useEffect(() => {
    return () => {
      completionDisposableRef.current?.dispose();
    };
  }, []);

  // Update Monaco diagnostic markers
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const model = editor.getModel();
    if (!model) return;

    const markers: monaco.editor.IMarkerData[] = diagnostics
      .filter((d) => d.location)
      .map((d) => ({
        severity:
          d.severity === 'error'
            ? monaco.MarkerSeverity.Error
            : d.severity === 'warning'
              ? monaco.MarkerSeverity.Warning
              : monaco.MarkerSeverity.Info,
        message: `[${d.stage}] ${d.message}`,
        startLineNumber: d.location!.line,
        startColumn: d.location!.column,
        endLineNumber: d.location!.endLine ?? d.location!.line,
        endColumn: d.location!.endColumn ?? d.location!.column + 4,
      }));
    monaco.editor.setModelMarkers(model, 'cupl', markers);
  }, [diagnostics]);

  // Jump to diagnostic line/col
  useEffect(() => {
    if (!jumpToLocation || !editorRef.current) return;
    const ed = editorRef.current;
    ed.revealLineInCenter(jumpToLocation.line);
    ed.setPosition({ lineNumber: jumpToLocation.line, column: jumpToLocation.column });
    ed.focus();
  }, [jumpToLocation]);

  ensureCuplLanguageRegistered();

  return (
    <div className="flex flex-col h-full bg-[#0b0e14]">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#111622] border-b border-[#1e293b] text-xs text-slate-400">
        <div className="flex items-center gap-3">
          <span className="text-slate-200 font-medium">CUPL Source</span>
          <span className="text-slate-600">·</span>
          <span className="font-mono text-slate-400">
            Target:{' '}
            {deviceId === 'GAL16V8D'
              ? 'GAL16V8 (g16v8)'
              : deviceId === 'GAL20V8D'
                ? 'GAL20V8 (g20v8)'
                : deviceId === 'GAL22V10D'
                  ? 'GAL22V10 (g22v10)'
                  : deviceId === 'ATF1504AS'
                    ? 'ATF1504AS (f1504as)'
                    : 'ATF1508AS (f1508as)'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setShowSyntaxHelp((prev) => !prev)}
            className={`px-2 py-0.5 rounded border flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              showSyntaxHelp
                ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                : 'border-[#1e293b] bg-[#161c2a] hover:bg-[#1e293b] text-slate-300'
            }`}
            title="Zobrazit rezervovaná klíčová slova a přehled syntaxe CUPL"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Klíčová slova &amp; syntaxe
          </button>
          {onInsertTemplate && (
            <>
              <button
                type="button"
                onClick={() => onInsertTemplate('GAL16V8D')}
                className="px-2 py-0.5 rounded border border-[#1e293b] bg-[#161c2a] hover:bg-[#1e293b] text-slate-300 transition-colors whitespace-nowrap shrink-0"
              >
                GAL16V8
              </button>
              <button
                type="button"
                onClick={() => onInsertTemplate('GAL20V8D')}
                className="px-2 py-0.5 rounded border border-[#1e293b] bg-[#161c2a] hover:bg-[#1e293b] text-slate-300 transition-colors whitespace-nowrap shrink-0"
              >
                GAL20V8
              </button>
              <button
                type="button"
                onClick={() => onInsertTemplate('GAL22V10D')}
                className="px-2 py-0.5 rounded border border-[#1e293b] bg-[#161c2a] hover:bg-[#1e293b] text-slate-300 transition-colors whitespace-nowrap shrink-0"
              >
                GAL22V10
              </button>
              <button
                type="button"
                onClick={() => onInsertTemplate('ATF1504AS')}
                className="px-2 py-0.5 rounded border border-sky-500/30 bg-[#161c2a] hover:bg-[#1e293b] text-sky-300 transition-colors whitespace-nowrap shrink-0"
              >
                ATF1504
              </button>
              <button
                type="button"
                onClick={() => onInsertTemplate('ATF1508AS')}
                className="px-2 py-0.5 rounded border border-sky-500/30 bg-[#161c2a] hover:bg-[#1e293b] text-sky-300 transition-colors whitespace-nowrap shrink-0"
              >
                ATF1508
              </button>
            </>
          )}
        </div>
      </div>

      {showSyntaxHelp && (
        <div className="bg-[#0f1522] border-b border-[#1e293b] px-3 py-2.5 text-[11px] text-slate-300 max-h-64 overflow-y-auto">
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold text-slate-100">
              Referenční přehled CUPL — zakázaná klíčová slova a syntaxe
            </span>
            <button
              type="button"
              onClick={() => setShowSyntaxHelp(false)}
              className="text-slate-500 hover:text-slate-200 p-0.5"
              title="Zavřít nápovědu"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-2 bg-[#131926] border border-[#1e293b] rounded p-2">
              <div className="text-[11px] font-semibold text-rose-300">
                Rezervovaná klíčová slova (NELZE použít jako název signálu/pinu)
              </div>
              <div>
                <span className="text-slate-400">Rezervované / nepodporované příkazy: </span>
                <span className="font-mono text-rose-300">
                  {CUPL_RESERVED_STATEMENT_KEYWORDS.join(', ')}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Deklarace a hlavička: </span>
                <span className="font-mono text-sky-300">
                  {[...CUPL_DECLARATION_KEYWORDS, ...CUPL_HEADER_KEYWORDS].join(', ')}
                </span>
              </div>
              <p className="text-slate-400 leading-relaxed">
                Např. <code className="text-rose-300">OUT</code> je vyhrazené slovo CUPL — místo něj použijte{' '}
                <code className="text-emerald-300">Y</code>, <code className="text-emerald-300">CLK_OUT</code> nebo{' '}
                <code className="text-emerald-300">NCLK</code>. Mezi <code className="text-sky-300">PIN</code> a číslem
                musí být mezera (<code className="text-emerald-300">PIN 23 = ...</code>, ne <code className="text-rose-300">Pin23</code>).
              </p>
            </div>

            <div className="space-y-2 bg-[#131926] border border-[#1e293b] rounded p-2">
              <div className="text-[11px] font-semibold text-emerald-300">
                Podporovaná syntaxe, operátory a příklad
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-slate-300">
                <div><code className="text-amber-300">!</code> negace (NOT)</div>
                <div><code className="text-amber-300">&amp;</code> součin (AND)</div>
                <div><code className="text-amber-300">#</code> součet (OR)</div>
                <div><code className="text-amber-300">$</code> exklusivní OR (XOR)</div>
                <div><code className="text-emerald-300">.D .T .OE</code> D/T registr / tristate</div>
                <div><code className="text-emerald-300">.AR .SP</code> reset / preset (22V10/CPLD)</div>
                <div><code className="text-sky-300">.AP .CK .CE</code> CPLD makrobuňky</div>
                <div><code className="text-sky-300">NODE</code> interní uzel (ATF1504/1508)</div>
                <div><code className="text-amber-300">'b'10 'h'FF</code> číselné soustavy</div>
                <div><code className="text-sky-300">FIELD / TABLE</code> vektorové rovnice i tabulky</div>
              </div>
              <pre className="font-mono text-[10.5px] bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 overflow-x-auto">
{`PIN [2..5] = [A0..A3];  FIELD IN = [A3..A0];
NODE PRE;  PIN 41 = Q0;  /* CPLD ATF1504/1508 */
Q0.T = PRE; Q0.CE = EN; Q0.AR = RST; Q0.CK = CLK;`}
              </pre>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0">
        <Editor
          height="100%"
          language="cupl"
          theme="gal-studio-dark"
          value={value}
          onChange={(v) => onChange(v ?? '')}
          onMount={handleMount}
          options={{
            readOnly,
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: 13,
            lineHeight: 20,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 2,
            renderLineHighlight: 'all',
            bracketPairColorization: { enabled: true },
          }}
        />
      </div>
    </div>
  );
}
