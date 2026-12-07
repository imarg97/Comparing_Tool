import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import Editor, { OnMount } from '@monaco-editor/react';
import type * as monacoEditor from 'monaco-editor';
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ChevronDown,
  Copy,
  Check,
  Trash2,
  Sparkles,
  FolderOpen,
  FileCode2,
  Home,
} from 'lucide-react';
import {
  CheckerMode,
  SyntaxIssue,
  validateSyntax,
  formatSyntaxContent,
} from '@shared/comparison-engine/syntax-checker.js';

interface SyntaxCheckerViewProps {
  onGoHome: () => void;
  onUpdateStatus: (text: string, count?: number, durationMs?: number) => void;
}

const MODE_META: Record<
  CheckerMode,
  {
    label: string;
    subtitle: string;
    badge: string;
    badgeBg: string;
    monacoLang: string;
    placeholder: string;
    sample: string;
  }
> = {
  yaml: {
    label: 'YAML Checker',
    subtitle: 'The YAML Syntax & Indentation Validator',
    badge: '-Y-',
    badgeBg: 'bg-indigo-600 text-white',
    monacoLang: 'yaml',
    placeholder: '# Paste or drop YAML (e.g. values.yaml, Kubernetes manifest) here...',
    sample: `# Sample Helm values.yaml
replicaCount: 2
image:
  repository: registry.internal/mdiff-web
  tag: "10.5"
  pullPolicy: IfNotPresent

service:
  type: ClusterIP
  port: 8080

resources:
  limits:
    cpu: 500m
    memory: 512Mi
`,
  },
  json: {
    label: 'JSON Checker',
    subtitle: 'The JSON Syntax & Bracket Validator',
    badge: '{ }',
    badgeBg: 'bg-emerald-600 text-white',
    monacoLang: 'json',
    placeholder: '// Paste or drop JSON payload here...',
    sample: `{
  "app": "mDiff Comparison Suite",
  "version": "10.5",
  "features": ["folder-compare", "text-compare", "config-xml", "syntax-checker"],
  "release": {
    "channel": "internal",
    "stable": true
  }
}
`,
  },
  xml: {
    label: 'XML Checker',
    subtitle: 'The XML Tag & Well-Formedness Validator',
    badge: '< >',
    badgeBg: 'bg-sky-600 text-white',
    monacoLang: 'xml',
    placeholder: '<!-- Paste or drop XML configuration here... -->',
    sample: `<?xml version="1.0" encoding="UTF-8"?>
<configuration version="10.5">
  <server>
    <host>10.10.84.22</host>
    <port>8097</port>
  </server>
</configuration>
`,
  },
};

export const SyntaxCheckerView: React.FC<SyntaxCheckerViewProps> = ({
  onGoHome,
  onUpdateStatus,
}) => {
  const [mode, setMode] = useState<CheckerMode>('yaml');
  const [content, setContent] = useState<string>('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [formatError, setFormatError] = useState<string | null>(null);
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains('dark'),
  );

  const editorRef = useRef<monacoEditor.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof monacoEditor | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'));
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const validation = useMemo(() => validateSyntax(content, mode), [content, mode]);

  // Sync Monaco error/warning squiggles
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;
    const model = editor.getModel();
    if (!model) return;

    const markers: monacoEditor.editor.IMarkerData[] = [
      ...validation.errors.map((err) => ({
        severity: monaco.MarkerSeverity.Error,
        message: err.message,
        startLineNumber: err.line,
        startColumn: err.column,
        endLineNumber: err.line,
        endColumn: Math.max(err.column + 1, model.getLineMaxColumn(Math.min(err.line, model.getLineCount()))),
      })),
      ...validation.warnings.map((warn) => ({
        severity: monaco.MarkerSeverity.Warning,
        message: warn.message,
        startLineNumber: warn.line,
        startColumn: warn.column,
        endLineNumber: warn.line,
        endColumn: Math.max(warn.column + 1, model.getLineMaxColumn(Math.min(warn.line, model.getLineCount()))),
      })),
    ];
    monaco.editor.setModelMarkers(model, 'mdiff-syntax-checker', markers);
  }, [validation]);

  useEffect(() => {
    if (validation.isEmpty) {
      onUpdateStatus(`${MODE_META[mode].label} ready`);
    } else if (validation.valid) {
      onUpdateStatus(`Valid ${mode.toUpperCase()}`, validation.stats.lines);
    } else {
      onUpdateStatus(
        `${validation.errors.length} ${mode.toUpperCase()} syntax error(s)`,
        validation.errors.length,
      );
    }
  }, [validation, mode, onUpdateStatus]);

  const handleEditorMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    editor.focus();
  };

  const jumpToIssue = useCallback((issue: SyntaxIssue) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.revealLineInCenter(issue.line);
    editor.setPosition({ lineNumber: issue.line, column: issue.column });
    editor.focus();
  }, []);

  const handleFormat = () => {
    setFormatError(null);
    const res = formatSyntaxContent(content, mode);
    if (res.ok && res.formatted !== undefined) {
      setContent(res.formatted);
    } else if (res.error) {
      setFormatError(res.error);
    }
  };

  const handleCopy = async () => {
    if (!content) return;
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const detectModeFromFilename = (name: string): CheckerMode | null => {
    const lower = name.toLowerCase();
    if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
    if (lower.endsWith('.json')) return 'json';
    if (lower.endsWith('.xml') || lower.endsWith('.xsd') || lower.endsWith('.plist') || lower.endsWith('.svg')) {
      return 'xml';
    }
    return null;
  };

  const loadFileObject = async (file: File) => {
    const text = await file.text();
    const detected = detectModeFromFilename(file.name);
    if (detected) setMode(detected);
    setLoadedFileName(file.name);
    setFormatError(null);
    setContent(text);
  };

  const handleBrowse = async () => {
    if (window.diffxAPI?.selectFile && window.diffxAPI?.readFile) {
      const filePath = await window.diffxAPI.selectFile();
      if (filePath) {
        const res = await window.diffxAPI.readFile(filePath);
        if (typeof res.content === 'string') {
          const base = filePath.split(/[/\\]/).pop() || filePath;
          const detected = detectModeFromFilename(base);
          if (detected) setMode(detected);
          setLoadedFileName(base);
          setFormatError(null);
          setContent(res.content);
        }
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const meta = MODE_META[mode];

  return (
    <div
      className="flex flex-col flex-1 h-full overflow-hidden bg-neutral-50 dark:bg-[#1e1e1e]"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) await loadFileObject(file);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".yaml,.yml,.json,.xml,.xsd,.txt"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file) await loadFileObject(file);
          e.target.value = '';
        }}
      />

      {/* Top Checker Header Bar (yamlchecker.com inspired) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-white dark:bg-[#252526] border-b border-neutral-200 dark:border-neutral-800 shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={onGoHome}
            title="Back to Home Dashboard"
            className="p-1.5 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 transition-colors"
          >
            <Home className="w-4 h-4" />
          </button>

          {/* Mode Dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button
              onClick={() => setDropdownOpen((o) => !o)}
              className="flex items-center gap-3 px-2.5 py-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-left"
            >
              <span
                className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs tracking-tight shadow-sm ${meta.badgeBg}`}
              >
                {meta.badge}
              </span>
              <div>
                <div className="flex items-center gap-1.5 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  {meta.label}
                  <ChevronDown className="w-4 h-4 text-neutral-400" />
                </div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  {meta.subtitle}
                </div>
              </div>
            </button>

            {dropdownOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-80 bg-white dark:bg-[#252526] border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-xl py-1.5 z-50">
                {(['yaml', 'json', 'xml'] as CheckerMode[]).map((m) => {
                  const item = MODE_META[m];
                  const active = m === mode;
                  return (
                    <button
                      key={m}
                      onClick={() => {
                        setMode(m);
                        setFormatError(null);
                        setDropdownOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-left transition-colors ${
                        active
                          ? 'bg-indigo-50 dark:bg-indigo-950/40'
                          : 'hover:bg-neutral-100 dark:hover:bg-neutral-800'
                      }`}
                    >
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-[11px] shrink-0 ${item.badgeBg}`}
                      >
                        {item.badge}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                          {item.label}
                        </div>
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                          {item.subtitle}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {loadedFileName && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-neutral-100 dark:bg-neutral-800 text-xs text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700">
              <FileCode2 className="w-3.5 h-3.5 text-indigo-500" />
              {loadedFileName}
            </span>
          )}
        </div>

        {/* Action Toolbar */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleBrowse}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 transition-colors"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Open File
          </button>
          <button
            onClick={() => {
              setFormatError(null);
              setLoadedFileName(null);
              setContent(meta.sample);
            }}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 transition-colors"
          >
            Load Sample
          </button>
          <button
            onClick={handleFormat}
            disabled={!content.trim()}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Format / Indentation
          </button>
          <button
            onClick={handleCopy}
            disabled={!content}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 disabled:opacity-40 text-neutral-700 dark:text-neutral-200 transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            onClick={() => {
              setContent('');
              setLoadedFileName(null);
              setFormatError(null);
            }}
            disabled={!content}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:text-rose-600 disabled:opacity-40 text-neutral-700 dark:text-neutral-200 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>
      </div>

      {/* Live Validation Banner */}
      <div
        className={`px-4 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 shrink-0 ${
          validation.isEmpty
            ? 'bg-neutral-100 dark:bg-[#232529] border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400'
            : validation.valid
              ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-300'
        }`}
      >
        <div className="flex items-center gap-2 font-medium">
          {validation.isEmpty ? (
            <span>Paste {mode.toUpperCase()} content below or drag &amp; drop a file to validate syntax and indentation.</span>
          ) : validation.valid ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Valid {mode.toUpperCase()} — No syntax, bracket, or indentation errors found.</span>
            </>
          ) : (
            <>
              <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>
                Invalid {mode.toUpperCase()} — {validation.errors.length} error
                {validation.errors.length === 1 ? '' : 's'} detected (click an issue below to jump to line).
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3 text-[11px] opacity-80">
          <span>Lines: {validation.stats.lines}</span>
          <span>Chars: {validation.stats.characters}</span>
          {validation.stats.documentCount !== undefined && validation.stats.documentCount > 0 && (
            <span>Docs: {validation.stats.documentCount}</span>
          )}
          {validation.stats.topLevelKeys !== undefined && (
            <span>Top Keys: {validation.stats.topLevelKeys}</span>
          )}
        </div>
      </div>

      {formatError && (
        <div className="px-4 py-1.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{formatError}</span>
        </div>
      )}

      {/* Single-Screen Editor Area */}
      <div className="relative flex-1 min-h-0">
        {isDragging && (
          <div className="absolute inset-0 z-20 bg-indigo-500/15 border-2 border-dashed border-indigo-500 flex items-center justify-center pointer-events-none">
            <div className="px-5 py-3 rounded-xl bg-white dark:bg-neutral-900 shadow-lg text-sm font-semibold text-indigo-600 dark:text-indigo-400">
              Drop YAML / JSON / XML file to validate
            </div>
          </div>
        )}

        {!content && (
          <div className="pointer-events-none absolute left-16 top-3 z-10 text-xs font-mono text-neutral-400/80 select-none">
            {meta.placeholder}
          </div>
        )}

        <Editor
          height="100%"
          language={meta.monacoLang}
          theme={isDark ? 'vs-dark' : 'vs'}
          value={content}
          onChange={(val) => {
            setFormatError(null);
            setContent(val ?? '');
          }}
          onMount={handleEditorMount}
          options={{
            minimap: { enabled: false },
            fontSize: 13,
            tabSize: 2,
            insertSpaces: true,
            automaticLayout: true,
            scrollBeyondLastLine: false,
            renderWhitespace: 'boundary',
            guides: { indentation: true, bracketPairs: true },
            wordWrap: 'off',
            padding: { top: 10, bottom: 10 },
          }}
        />
      </div>

      {/* Diagnostic Issues Drawer (only shown when errors or warnings exist) */}
      {(validation.errors.length > 0 || validation.warnings.length > 0) && (
        <div className="max-h-44 overflow-y-auto bg-white dark:bg-[#252526] border-t border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-100 dark:divide-neutral-800 shrink-0">
          {validation.errors.map((err, idx) => (
            <button
              key={`err-${idx}`}
              onClick={() => jumpToIssue(err)}
              className="w-full px-4 py-2 text-left flex items-start gap-2.5 hover:bg-rose-50/70 dark:hover:bg-rose-950/25 transition-colors text-xs"
            >
              <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              <span className="font-mono font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                Ln {err.line}, Col {err.column}
              </span>
              <span className="text-neutral-800 dark:text-neutral-200 flex-1">{err.message}</span>
              {err.code && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-500">
                  {err.code}
                </span>
              )}
            </button>
          ))}
          {validation.warnings.map((warn, idx) => (
            <button
              key={`warn-${idx}`}
              onClick={() => jumpToIssue(warn)}
              className="w-full px-4 py-2 text-left flex items-start gap-2.5 hover:bg-amber-50/70 dark:hover:bg-amber-950/25 transition-colors text-xs"
            >
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <span className="font-mono font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                Ln {warn.line}, Col {warn.column}
              </span>
              <span className="text-neutral-800 dark:text-neutral-200 flex-1">{warn.message}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
