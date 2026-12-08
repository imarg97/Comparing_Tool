import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import Editor, { OnMount } from '@monaco-editor/react';
import type * as monacoEditor from 'monaco-editor';
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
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
  zoomLevel?: number;
  isActive?: boolean;
  onRecordRecent?: (filePathOrName: string, modeLabel: string) => void;
  openFileRequest?: { path: string; mode?: CheckerMode; seq: number } | null;
}

const CHECKER_STATE_KEY = 'mdiff_checker_state';

const MODE_META: Record<
  CheckerMode,
  {
    label: string;
    subtitle: string;
    validText: string;
    badge: string;
    badgeBg: string;
    monacoLang: string;
    placeholder: string;
    sample: string;
  }
> = {
  yaml: {
    label: 'YAML Checker',
    subtitle: 'The YAML Syntax Validator',
    validText: 'Valid YAML!',
    badge: '-Y-',
    badgeBg: 'bg-indigo-600 text-white',
    monacoLang: 'yaml',
    placeholder: '# Enter YAML here...',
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
    subtitle: 'The JSON Syntax Validator',
    validText: 'Valid JSON!',
    badge: '{ }',
    badgeBg: 'bg-emerald-600 text-white',
    monacoLang: 'json',
    placeholder: '// Enter JSON here...',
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
    subtitle: 'The XML Syntax Validator',
    validText: 'Valid XML!',
    badge: '< >',
    badgeBg: 'bg-sky-600 text-white',
    monacoLang: 'xml',
    placeholder: '<!-- Enter XML here... -->',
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

function registerYamlCheckerTheme(monaco: typeof monacoEditor) {
  monaco.editor.defineTheme('yamlchecker-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: '', foreground: 'eeffff', background: '263238' },
      { token: 'type', foreground: 'f07178', fontStyle: 'bold' },
      { token: 'key', foreground: 'f07178' },
      { token: 'tag', foreground: 'f07178' },
      { token: 'attribute.name', foreground: 'ffcb6b' },
      { token: 'attribute.value', foreground: 'c3e88d' },
      { token: 'string', foreground: 'eeffff' },
      { token: 'string.yaml', foreground: 'eeffff' },
      { token: 'string.key.json', foreground: 'f07178' },
      { token: 'string.value.json', foreground: 'eeffff' },
      { token: 'number', foreground: 'c792ea' },
      { token: 'keyword', foreground: 'c792ea' },
      { token: 'comment', foreground: '607d8b', fontStyle: 'italic' },
      { token: 'operators', foreground: '89ddff' },
      { token: 'delimiter', foreground: '89ddff' },
    ],
    colors: {
      'editor.background': '#263238',
      'editor.foreground': '#eeffff',
      'editor.lineHighlightBackground': '#2e3c43',
      'editor.selectionBackground': '#37474f',
      'editorCursor.foreground': '#ffcc00',
      'editorGutter.background': '#263238',
      'editorLineNumber.foreground': '#607d8b',
      'editorLineNumber.activeForeground': '#cfd8dc',
      'editorIndentGuide.background': '#263238',
      'editorIndentGuide.activeBackground': '#263238',
      'scrollbarSlider.background': '#455a6480',
      'scrollbarSlider.hoverBackground': '#607d8ba0',
      'scrollbarSlider.activeBackground': '#78909cc0',
    },
  });
}

export const SyntaxCheckerView: React.FC<SyntaxCheckerViewProps> = ({
  onGoHome,
  onUpdateStatus,
  zoomLevel = 100,
  isActive = true,
  onRecordRecent,
  openFileRequest,
}) => {
  const [mode, setMode] = useState<CheckerMode>(() => {
    try {
      const saved = localStorage.getItem(CHECKER_STATE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.mode === 'yaml' || parsed.mode === 'json' || parsed.mode === 'xml') {
          return parsed.mode;
        }
      }
    } catch {
      // ignore
    }
    return 'yaml';
  });
  const [content, setContent] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(CHECKER_STATE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.content === 'string') return parsed.content;
      }
    } catch {
      // ignore
    }
    return '';
  });
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [formatError, setFormatError] = useState<string | null>(null);
  const [loadedFileName, setLoadedFileName] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem(CHECKER_STATE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.loadedFileName === 'string') return parsed.loadedFileName;
      }
    } catch {
      // ignore
    }
    return null;
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        CHECKER_STATE_KEY,
        JSON.stringify({ mode, content, loadedFileName }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [mode, content, loadedFileName]);
  const [isDragging, setIsDragging] = useState(false);
  const [resultMinimized, setResultMinimized] = useState(false);

  const editorRef = useRef<monacoEditor.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof monacoEditor | null>(null);
  const decorationsRef = useRef<monacoEditor.editor.IEditorDecorationsCollection | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const scaledFontSize = Math.max(10, Math.round((14 * zoomLevel) / 100));
  const scaledLineHeight = Math.max(16, Math.round((22 * zoomLevel) / 100));

  useEffect(() => {
    editorRef.current?.updateOptions({
      fontSize: scaledFontSize,
      lineHeight: scaledLineHeight,
    });
  }, [scaledFontSize, scaledLineHeight]);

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

  // Sync Monaco error/warning markers AND full-line reddish-brown error highlight
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;
    const model = editor.getModel();
    if (!model) return;

    const lineCount = model.getLineCount();
    const markers: monacoEditor.editor.IMarkerData[] = [
      ...validation.errors.map((err) => {
        const safeLine = Math.min(Math.max(1, err.line), lineCount);
        return {
          severity: monaco.MarkerSeverity.Error,
          message: err.message,
          startLineNumber: safeLine,
          startColumn: err.column,
          endLineNumber: safeLine,
          endColumn: Math.max(err.column + 1, model.getLineMaxColumn(safeLine)),
        };
      }),
      ...validation.warnings.map((warn) => {
        const safeLine = Math.min(Math.max(1, warn.line), lineCount);
        return {
          severity: monaco.MarkerSeverity.Warning,
          message: warn.message,
          startLineNumber: safeLine,
          startColumn: warn.column,
          endLineNumber: safeLine,
          endColumn: Math.max(warn.column + 1, model.getLineMaxColumn(safeLine)),
        };
      }),
    ];
    monaco.editor.setModelMarkers(model, 'mdiff-syntax-checker', markers);

    const newDecorations: monacoEditor.editor.IModelDeltaDecoration[] = validation.errors.map((err) => {
      const safeLine = Math.min(Math.max(1, err.line), lineCount);
      return {
        range: new monaco.Range(safeLine, 1, safeLine, 1),
        options: {
          isWholeLine: true,
          className: 'mdiff-syntax-error-line',
        },
      };
    });

    if (decorationsRef.current) {
      decorationsRef.current.set(newDecorations);
    } else {
      decorationsRef.current = editor.createDecorationsCollection(newDecorations);
    }
  }, [validation]);

  useEffect(() => {
    if (!isActive) return;
    if (validation.isEmpty) {
      onUpdateStatus(`${MODE_META[mode].label} ready`);
    } else if (validation.valid) {
      onUpdateStatus(`${MODE_META[mode].validText}`, validation.stats.lines);
    } else {
      onUpdateStatus(
        `${validation.errors.length} ${mode.toUpperCase()} syntax error(s)`,
        validation.errors.length,
      );
    }
  }, [validation, mode, onUpdateStatus, isActive]);

  useEffect(() => {
    if (!openFileRequest?.path || !window.diffxAPI?.readFile) return;
    window.diffxAPI.readFile(openFileRequest.path).then((res) => {
      if (typeof res.content === 'string') {
        const base = openFileRequest.path.split(/[/\\]/).pop() || openFileRequest.path;
        const detected = openFileRequest.mode || detectModeFromFilename(base);
        if (detected) setMode(detected);
        setLoadedFileName(base);
        setFormatError(null);
        setContent(res.content);
      }
    });
  }, [openFileRequest]);

  useEffect(() => {
    if (isActive && monacoRef.current) {
      monacoRef.current.editor.setTheme('yamlchecker-dark');
    }
  }, [isActive]);

  const handleEditorMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    registerYamlCheckerTheme(monaco);
    monaco.editor.setTheme('yamlchecker-dark');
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

  const loadFileObject = useCallback(
    async (file: File) => {
      let text = '';
      const electronPath = window.diffxAPI?.getPathForFile?.(file);
      if (electronPath && window.diffxAPI?.readFile) {
        const res = await window.diffxAPI.readFile(electronPath);
        if (typeof res.content === 'string') {
          text = res.content;
        }
      }
      if (!text) {
        text = await file.text();
      }
      const detected = detectModeFromFilename(file.name);
      const nextMode = detected || mode;
      if (detected) setMode(detected);
      setLoadedFileName(file.name);
      setFormatError(null);
      setContent(text);
      onRecordRecent?.(electronPath || file.name, MODE_META[nextMode].label);
    },
    [mode, onRecordRecent],
  );

  // Native window-level capture drag-and-drop so first launch never shows forbidden cursor over Monaco
  useEffect(() => {
    if (!isActive) return;
    const onWinDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        setIsDragging(true);
      }
    };
    const onWinDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        setIsDragging(true);
      }
    };
    const onWinDragLeave = (e: DragEvent) => {
      if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
        setIsDragging(false);
      }
    };
    const onWinDrop = async (e: DragEvent) => {
      if (e.dataTransfer?.files?.length) {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
        await loadFileObject(e.dataTransfer.files[0]);
      }
    };
    window.addEventListener('dragenter', onWinDragEnter, { capture: true });
    window.addEventListener('dragover', onWinDragOver, { capture: true });
    window.addEventListener('dragleave', onWinDragLeave, { capture: true });
    window.addEventListener('drop', onWinDrop, { capture: true });
    return () => {
      window.removeEventListener('dragenter', onWinDragEnter, { capture: true });
      window.removeEventListener('dragover', onWinDragOver, { capture: true });
      window.removeEventListener('dragleave', onWinDragLeave, { capture: true });
      window.removeEventListener('drop', onWinDrop, { capture: true });
    };
  }, [loadFileObject, isActive]);

  const handleBrowse = async () => {
    if (window.diffxAPI?.selectFile && window.diffxAPI?.readFile) {
      const filePath = await window.diffxAPI.selectFile();
      if (filePath) {
        const res = await window.diffxAPI.readFile(filePath);
        if (typeof res.content === 'string') {
          const base = filePath.split(/[/\\]/).pop() || filePath;
          const detected = detectModeFromFilename(base);
          const nextMode = detected || mode;
          if (detected) setMode(detected);
          setLoadedFileName(base);
          setFormatError(null);
          setContent(res.content);
          onRecordRecent?.(filePath, MODE_META[nextMode].label);
        }
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const meta = MODE_META[mode];
  const primaryError = validation.errors[0];

  return (
    <div
      className="flex flex-col flex-1 h-full overflow-hidden bg-[#f5f6f8] dark:bg-[#18191c]"
      onDragEnterCapture={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        setIsDragging(true);
      }}
      onDragOverCapture={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        setIsDragging(true);
      }}
      onDragLeaveCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDragging(false);
        }
      }}
      onDropCapture={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
        const file = e.dataTransfer?.files?.[0];
        if (file) await loadFileObject(file);
      }}
    >
      <style>{`
        .mdiff-syntax-error-line {
          background-color: rgba(229, 57, 53, 0.22) !important;
          border-left: 3px solid #ef5350 !important;
        }
      `}</style>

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

      {/* Compact Single-Row Checker Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-white dark:bg-[#252526] border-b border-neutral-200 dark:border-neutral-800 shrink-0">
        <div className="flex items-center gap-2">
          <button
            onClick={onGoHome}
            title="Back to Home Dashboard"
            className="p-1 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 transition-colors"
          >
            <Home className="w-3.5 h-3.5" />
          </button>

          {/* Mode Dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button
              onClick={() => setDropdownOpen((o) => !o)}
              className="flex items-center gap-2 px-2 py-1 rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-left"
            >
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-[10px] tracking-tight shadow-xs ${meta.badgeBg}`}
              >
                {meta.badge}
              </span>
              <span className="flex items-center gap-1 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                {meta.label}
                <ChevronDown className="w-3.5 h-3.5 text-neutral-400" />
              </span>
            </button>

            {dropdownOpen && (
              <div className="absolute left-0 top-full mt-1 w-72 bg-white dark:bg-[#252526] border border-neutral-200 dark:border-neutral-700 rounded-lg shadow-xl py-1 z-50">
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
                      className={`w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors ${
                        active
                          ? 'bg-indigo-50 dark:bg-indigo-950/40'
                          : 'hover:bg-neutral-100 dark:hover:bg-neutral-800'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 ${item.badgeBg}`}
                      >
                        {item.badge}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                          {item.label}
                        </div>
                        <div className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate">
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
            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-[11px] text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700">
              <FileCode2 className="w-3 h-3 text-indigo-500" />
              {loadedFileName}
            </span>
          )}
        </div>

        {/* Compact Action Toolbar */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="hidden xl:flex items-center gap-2.5 mr-1 text-[11px] text-neutral-500 dark:text-neutral-400">
            <span>Lines: {validation.stats.lines}</span>
            <span>Chars: {validation.stats.characters}</span>
            {validation.stats.documentCount !== undefined && validation.stats.documentCount > 0 && (
              <span>Docs: {validation.stats.documentCount}</span>
            )}
          </div>

          <button
            onClick={handleBrowse}
            className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 transition-colors"
          >
            <FolderOpen className="w-3 h-3" />
            Open File
          </button>
          <button
            onClick={handleFormat}
            disabled={!content.trim()}
            className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white transition-colors"
          >
            <Sparkles className="w-3 h-3" />
            Format / Indentation
          </button>
          <button
            onClick={handleCopy}
            disabled={!content}
            className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 disabled:opacity-40 text-neutral-700 dark:text-neutral-200 transition-colors"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            onClick={() => {
              setContent('');
              setLoadedFileName(null);
              setFormatError(null);
            }}
            disabled={!content}
            className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:text-rose-600 disabled:opacity-40 text-neutral-700 dark:text-neutral-200 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            Clear
          </button>
        </div>
      </div>

      {formatError && (
        <div className="px-4 py-1.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{formatError}</span>
        </div>
      )}

      {/* Main Content Workspace (yamlchecker.com layout: dark slate editor + bottom status box) */}
      <div className="flex-1 min-h-0 flex flex-col p-3 sm:p-4 gap-3 overflow-hidden">
        {/* Single-Screen Dark Slate Editor */}
        <div
          className="syntax-checker-editor relative flex-1 min-h-[220px] rounded-lg overflow-hidden border border-neutral-300 dark:border-neutral-700 shadow-sm bg-[#263238]"
          style={
            {
              '--checker-font-size': `${scaledFontSize}px`,
              '--checker-line-height': `${scaledLineHeight}px`,
            } as React.CSSProperties
          }
        >
          {isDragging && (
            <div className="absolute inset-0 z-20 bg-indigo-500/20 border-2 border-dashed border-indigo-400 flex items-center justify-center pointer-events-none">
              <div className="px-5 py-3 rounded-xl bg-[#263238] text-white shadow-lg text-sm font-semibold border border-indigo-400">
                Drop YAML / JSON / XML file to validate
              </div>
            </div>
          )}

          {!content && (
            <div className="pointer-events-none absolute left-[68px] top-[12px] z-10 text-[14px] font-mono text-[#78909c] select-none">
              {meta.placeholder}
            </div>
          )}

          <Editor
            height="100%"
            language={meta.monacoLang}
            theme="yamlchecker-dark"
            value={content}
            onChange={(val) => {
              setFormatError(null);
              setContent(val ?? '');
            }}
            onMount={handleEditorMount}
            options={{
              minimap: { enabled: false },
              fontFamily: "'Consolas', 'Lucida Console', 'Courier New', 'DejaVu Sans Mono', Menlo, Monaco, monospace",
              fontSize: scaledFontSize,
              fontWeight: '500',
              lineHeight: scaledLineHeight,
              tabSize: 2,
              insertSpaces: true,
              automaticLayout: true,
              scrollBeyondLastLine: true,
              smoothScrolling: true,
              mouseWheelZoom: true,
              renderWhitespace: 'none',
              guides: { indentation: false, bracketPairs: false },
              folding: true,
              showFoldingControls: 'always',
              lineNumbersMinChars: 4,
              glyphMargin: false,
              scrollbar: {
                vertical: 'auto',
                horizontal: 'auto',
                verticalScrollbarSize: 10,
                horizontalScrollbarSize: 10,
                useShadows: false,
              },
              wordWrap: 'off',
              padding: { top: 12, bottom: 12 },
            }}
          />
        </div>

        {/* Bottom yamlchecker.com-Style Result Box */}
        <div className="shrink-0">
            {validation.isEmpty ? (
              <div className="px-4 py-3 rounded-md bg-white dark:bg-[#252526] border border-neutral-200 dark:border-neutral-700 text-xs text-neutral-500 dark:text-neutral-400 flex items-center justify-between">
                <span>
                  Paste {mode.toUpperCase()} content above or drag &amp; drop a file to validate syntax and indentation.
                </span>
              </div>
            ) : validation.valid ? (
              <div className="px-4 py-3.5 rounded-md bg-[#c8e6c9]/80 dark:bg-emerald-950/50 border border-[#66bb6a] dark:border-emerald-700 text-[#1b5e20] dark:text-emerald-300 flex items-center justify-between">
                <div className="flex items-center gap-2.5 font-mono text-sm font-semibold">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{meta.validText}</span>
                </div>
                <span className="text-[11px] font-mono opacity-80">
                  {validation.stats.lines} lines • {validation.stats.bytes} bytes
                </span>
              </div>
            ) : (
              <div className="rounded-md bg-[#ffcdd2]/80 dark:bg-rose-950/50 border border-[#e57373] dark:border-rose-700 text-[#b71c1c] dark:text-rose-200 overflow-hidden">
                <div className="px-4 py-2.5 flex items-center justify-between border-b border-[#ef9a9a]/60 dark:border-rose-800/60">
                  <button
                    onClick={() => primaryError && jumpToIssue(primaryError)}
                    className="flex items-center gap-2 font-mono text-xs sm:text-sm font-semibold text-left hover:underline"
                    title="Click to jump to error line in editor"
                  >
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>{primaryError?.message}</span>
                  </button>
                  <div className="flex items-center gap-3">
                    {validation.errors.length > 1 && (
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-rose-200/70 dark:bg-rose-900/60">
                        +{validation.errors.length - 1} more
                      </span>
                    )}
                    <button
                      onClick={() => setResultMinimized((v) => !v)}
                      className="p-1 rounded hover:bg-rose-200/60 dark:hover:bg-rose-900/50 transition-colors"
                      title={resultMinimized ? 'Expand Error Snippet' : 'Minimize Error Snippet'}
                    >
                      {resultMinimized ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {!resultMinimized && (
                  <div className="max-h-52 overflow-y-auto px-4 py-3 space-y-3">
                    {primaryError?.snippet && (
                      <pre
                        onClick={() => jumpToIssue(primaryError)}
                        className="font-mono text-[13px] leading-5 whitespace-pre overflow-x-auto cursor-pointer select-text"
                        title="Click to jump to line"
                      >
                        {primaryError.snippet}
                      </pre>
                    )}

                    {validation.errors.length > 1 && (
                      <div className="pt-2 border-t border-[#ef9a9a]/50 dark:border-rose-800/50 space-y-1">
                        {validation.errors.slice(1).map((err, idx) => (
                          <button
                            key={idx}
                            onClick={() => jumpToIssue(err)}
                            className="w-full text-left font-mono text-xs py-1 px-2 rounded hover:bg-rose-200/50 dark:hover:bg-rose-900/40 flex items-center gap-2"
                          >
                            <span className="font-bold shrink-0">Ln {err.line}:{err.column}</span>
                            <span className="truncate">{err.message}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
      </div>
    </div>
  );
};
