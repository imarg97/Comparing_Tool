import React, { useState, useEffect, useRef } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import {
  Boxes,
  FileCode,
  ArrowLeftRight,
  RefreshCw,
  Save,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  AlertCircle,
  ChevronDown,
  Home,
  FolderOpen,
  Database,
} from 'lucide-react';
import {
  FileContentResult,
  StructuredDiffRequest,
  StructuredDiffResult,
  StructuredFormat,
} from '@shared/types.js';
import { compareStructuredData, detectFormatFromContent } from '@shared/comparison-engine/structured.js';
import { formatIntelligentContent } from '@shared/comparison-engine/intelligent-formatter.js';
import {
  DiffChunk,
  normalizeLineChanges,
  findChunkAtLine,
  findChunkAtGap,
  executeChunkCopyL2R,
  executeChunkCopyR2L,
  executeSelectedLinesCopyL2R,
  executeSelectedLinesCopyR2L,
  collapseEditorGapViewZones,
  ChunkCopyRange,
  computeUnchangedRanges,
  computeDiffRanges,
  mapLineNumber,
  getAlignedLineNumbers,
} from '@shared/comparison-engine/diff-copy.js';
import { ConfirmModalConfig } from '../../components/ConfirmModal.js';
import { LineDetailInspector } from '../../components/LineDetailInspector.js';
import { DiffOverviewMap } from '../../components/DiffOverviewMap.js';
import { registerBrowserFile } from '../../utils/browser-api.js';
import { buildInlineDiffDecorations } from '@shared/comparison-engine/inline-diff.js';
import {
  registerBeyondCompareThemes,
  BEYOND_COMPARE_FONT_FAMILY,
  BEYOND_COMPARE_FONT_SIZE,
  BEYOND_COMPARE_LINE_HEIGHT,
  BEYOND_COMPARE_FONT_WEIGHT,
} from '../../utils/monaco-theme.js';

interface StructuredCompareViewProps {
  leftPath: string;
  rightPath: string;
  theme?: 'dark' | 'light';
  onSetLeftPath: (p: string) => void;
  onSetRightPath: (p: string) => void;
  onNavigateHome?: () => void;
  onRequestConfirm: (config: ConfirmModalConfig) => void;
  onUpdateStatus: (text: string, count?: number, durationMs?: number) => void;
}

export function detectFormatFromPath(filePath: string, content?: string): StructuredFormat {
  return detectFormatFromContent(content || '', filePath);
}

function formatFileMetadata(data: FileContentResult | null, filePath: string, format: string) {
  if (!filePath) return null;
  const bytes = data?.size ?? data?.content.length ?? 0;
  const formattedBytes = `${bytes.toLocaleString()} bytes`;
  const lineEnding = data?.content.includes('\r\n') ? 'CRLF' : 'UNIX (LF)';
  const now = new Date();
  const dateStr =
    now.toLocaleDateString() +
    ' ' +
    now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  return {
    dateStr,
    formattedBytes,
    spec: `${format.toUpperCase()} • UTF-8 • ${lineEnding}`,
  };
}

export const StructuredCompareView: React.FC<StructuredCompareViewProps> = ({
  leftPath,
  rightPath,
  theme = 'dark',
  onSetLeftPath,
  onSetRightPath,
  onNavigateHome,
  onRequestConfirm: _onRequestConfirm,
  onUpdateStatus,
}) => {
  // Format & Options
  const [format, setFormat] = useState<StructuredFormat>('yaml');
  const filterKubernetes = true;
  const [ignoreKeysInput, _setIgnoreKeysInput] = useState('metadata.resourceVersion, metadata.uid, status');

  // File Data
  const [leftData, setLeftData] = useState<FileContentResult | null>(null);
  const [rightData, setRightData] = useState<FileContentResult | null>(null);
  const [leftInitialContent, setLeftInitialContent] = useState<string>('');
  const [rightInitialContent, setRightInitialContent] = useState<string>('');
  const leftContentRef = useRef<string>('');
  const rightContentRef = useRef<string>('');
  const rawLeftContentRef = useRef<string>('');
  const rawRightContentRef = useRef<string>('');
  const [preFormatStructure, setPreFormatStructure] = useState<boolean>(false);
  const [ignoreWhitespace, setIgnoreWhitespace] = useState<boolean>(true);
  const [detectedFormatBadge, setDetectedFormatBadge] = useState<string>('');
  const [totalLineCount, setTotalLineCount] = useState<number>(1);

  // Dirty State
  const [leftDirty, setLeftDirty] = useState(false);
  const [rightDirty, setRightDirty] = useState(false);

  // Beyond Compare View Filters: 'all' | 'diffs' | 'same'
  const [activeFilter, setActiveFilter] = useState<'all' | 'diffs' | 'same'>('all');
  const renderSideBySide = true;

  // Status & Error
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Structured Diff Result & Inspector
  const [diffResult, setDiffResult] = useState<StructuredDiffResult | null>(null);
  const [showInspector, setShowInspector] = useState(false);

  // Cursor & Line Detail Tracking
  const [cursorLineNumber, setCursorLineNumber] = useState<number | null>(1);
  const [inspectionLeftLine, setInspectionLeftLine] = useState<number | null>(1);
  const [inspectionRightLine, setInspectionRightLine] = useState<number | null>(1);
  const [activeLeftLineText, setActiveLeftLineText] = useState<string>('');
  const [activeRightLineText, setActiveRightLineText] = useState<string>('');
  const [visibleStartLine, setVisibleStartLine] = useState<number>(1);
  const [visibleLineCount, setVisibleLineCount] = useState<number>(35);

  // Active Selected Diff Chunk (e.g. lines 74–87) & User Range Selection
  const [diffChunks, setDiffChunks] = useState<DiffChunk[]>([]);
  const [_activeDiffChunk, setActiveDiffChunk] = useState<DiffChunk | null>(null);
  const [activeSelection, setActiveSelection] = useState<{
    side: 'left' | 'right';
    startLine: number;
    endLine: number;
    text: string;
  } | null>(null);
  const activeSelectionRef = useRef<{
    side: 'left' | 'right';
    startLine: number;
    endLine: number;
    text: string;
  } | null>(null);



  // Drag and drop states across whole page
  const [isDraggingLeft, setIsDraggingLeft] = useState(false);
  const [isDraggingRight, setIsDraggingRight] = useState(false);
  const [dragHoverSide, setDragHoverSide] = useState<'left' | 'right' | null>(null);
  const dragCounterRef = useRef(0);

  interface DroppedItem {
    path: string;
    file: File;
  }

  const extractDroppedItems = (e: React.DragEvent): DroppedItem[] => {
    const items: DroppedItem[] = [];
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        const file = e.dataTransfer.files[i];
        let p = '';
        if (window.diffxAPI && typeof window.diffxAPI.getPathForFile === 'function') {
          try {
            p = window.diffxAPI.getPathForFile(file);
          } catch {
            // fallback
          }
        }
        if (!p) {
          p = (file as any).path || file.webkitRelativePath || file.name;
        }
        items.push({ path: p, file });
      }
    }
    return items;
  };

  const handleDropToSide = async (items: DroppedItem[], targetSide: 'left' | 'right') => {
    if (!items.length) return;
    if (items.length >= 2) {
      const leftItem = items[0];
      const rightItem = items[1];
      registerBrowserFile(leftItem.path, leftItem.file, 'left');
      registerBrowserFile(rightItem.path, rightItem.file, 'right');
      registerBrowserFile(leftItem.file.name, leftItem.file, 'left');
      registerBrowserFile(rightItem.file.name, rightItem.file, 'right');
      const leftTxt = await leftItem.file.text();
      const rightTxt = await rightItem.file.text();
      setLeftInitialContent(leftTxt);
      setRightInitialContent(rightTxt);
      leftContentRef.current = leftTxt;
      rightContentRef.current = rightTxt;
      setTotalLineCount(Math.max(1, leftTxt.split('\n').length, rightTxt.split('\n').length));
      setLeftDirty(false);
      setRightDirty(false);
      onSetLeftPath(leftItem.path);
      onSetRightPath(rightItem.path);
      onUpdateStatus(`Loaded Left (${leftItem.path}) and Right (${rightItem.path})`);
    } else {
      const item = items[0];
      try {
        registerBrowserFile(item.path, item.file, targetSide);
        registerBrowserFile(item.file.name, item.file, targetSide);
        const txt = await item.file.text();
        if (targetSide === 'left') {
          setLeftInitialContent(txt);
          leftContentRef.current = txt;
          setTotalLineCount((prev) => Math.max(1, txt.split('\n').length, prev));
          setLeftDirty(false);
          onSetLeftPath(item.path);
          onUpdateStatus(`Loaded Left config: ${item.path}`);
        } else {
          setRightInitialContent(txt);
          rightContentRef.current = txt;
          setTotalLineCount((prev) => Math.max(1, txt.split('\n').length, prev));
          setRightDirty(false);
          onSetRightPath(item.path);
          onUpdateStatus(`Loaded Right config: ${item.path}`);
        }
      } catch {
        onUpdateStatus(`Cannot read "${item.path}" as a text/config file (use Folder Compare for directories)`);
      }
    }
  };

  const handleDropLeft = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingLeft(false);
    setDragHoverSide(null);
    dragCounterRef.current = 0;
    const items = extractDroppedItems(e);
    handleDropToSide(items, 'left');
  };

  const handleDropRight = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingRight(false);
    setDragHoverSide(null);
    dragCounterRef.current = 0;
    const items = extractDroppedItems(e);
    handleDropToSide(items, 'right');
  };

  const handleContainerDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current++;
  };

  const handleContainerDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const rect = e.currentTarget.getBoundingClientRect();
    const midX = rect.left + rect.width / 2;
    const side = e.clientX < midX ? 'left' : 'right';
    setDragHoverSide(side);
  };

  const handleContainerDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current--;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setDragHoverSide(null);
    }
  };

  const handleContainerDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const side = dragHoverSide || 'left';
    dragCounterRef.current = 0;
    setDragHoverSide(null);
    const items = extractDroppedItems(e);
    handleDropToSide(items, side);
  };

  // Monaco Ref
  const diffEditorRef = useRef<any>(null);
  const leftDecorationsRef = useRef<string[]>([]);
  const rightDecorationsRef = useRef<string[]>([]);
  const copiedHighlightDecsRef = useRef<{ left: string[]; right: string[] }>({ left: [], right: [] });
  const chunksRef = useRef<DiffChunk[]>([]);
  const canonicalChunksRef = useRef<DiffChunk[]>([]);
  chunksRef.current = diffChunks;

  // Active focus side for shortcuts & save
  const [activeFocusSide, setActiveFocusSide] = useState<'left' | 'right'>('right');
  const [lastModifiedSide, setLastModifiedSide] = useState<'left' | 'right'>('right');

  // Jump to diff chunk cleanly (centers on diff, sets cursor, updates inspection)
  const handleJumpToChunk = (chunk: DiffChunk) => {
    if (!diffEditorRef.current) return;
    try {
      const origEditor = diffEditorRef.current.getOriginalEditor();
      const modEditor = diffEditorRef.current.getModifiedEditor();

      if (chunk.originalStart > 0 && chunk.modifiedStart > 0) {
        origEditor.revealLineInCenter(chunk.originalStart);
        modEditor.revealLineInCenter(chunk.modifiedStart);
        origEditor.setPosition({ lineNumber: chunk.originalStart, column: 1 });
        origEditor.focus();
        setActiveFocusSide('left');
        updateLineDetails(chunk.originalStart, 'left');
        setActiveDiffChunk(chunk);
      } else if (chunk.originalStart > 0) {
        origEditor.revealLineInCenter(chunk.originalStart);
        origEditor.setPosition({ lineNumber: chunk.originalStart, column: 1 });
        origEditor.focus();
        setActiveFocusSide('left');
        updateLineDetails(chunk.originalStart, 'left');
        setActiveDiffChunk(chunk);
      } else if (chunk.modifiedStart > 0) {
        modEditor.revealLineInCenter(chunk.modifiedStart);
        modEditor.setPosition({ lineNumber: chunk.modifiedStart, column: 1 });
        modEditor.focus();
        setActiveFocusSide('right');
        updateLineDetails(chunk.modifiedStart, 'right');
        setActiveDiffChunk(chunk);
      }
    } catch {
      // non-fatal
    }
  };

  // Flash highlight on copied differences (L2R or R2L) with Beyond Compare smooth animation
  const flashCopiedHighlight = (side: 'left' | 'right', startLine: number, endLine: number, shouldFocus: boolean = false) => {
    if (!diffEditorRef.current) return;
    try {
      const editor = side === 'left' ? diffEditorRef.current.getOriginalEditor() : diffEditorRef.current.getModifiedEditor();
      if (!editor) return;

      const s = Math.max(1, startLine);
      const e = Math.max(s, endLine);
      const model = editor.getModel();
      if (!model) return;

      const decs = [
        {
          range: {
            startLineNumber: s,
            startColumn: 1,
            endLineNumber: e,
            endColumn: model.getLineMaxColumn(e) || 1,
          },
          options: {
            isWholeLine: true,
            className: 'diffx-copied-highlight-line',
          },
        },
      ];

      if (side === 'left') {
        copiedHighlightDecsRef.current.left = editor.deltaDecorations(copiedHighlightDecsRef.current.left, decs);
      } else {
        copiedHighlightDecsRef.current.right = editor.deltaDecorations(copiedHighlightDecsRef.current.right, decs);
      }

      if (shouldFocus) {
        editor.setPosition({ lineNumber: s, column: 1 });
        editor.focus();
      }

      setTimeout(() => {
        if (!diffEditorRef.current) return;
        try {
          if (side === 'left') {
            copiedHighlightDecsRef.current.left = editor.deltaDecorations(copiedHighlightDecsRef.current.left, []);
          } else {
            copiedHighlightDecsRef.current.right = editor.deltaDecorations(copiedHighlightDecsRef.current.right, []);
          }
        } catch {
          // ignore
        }
      }, 850);
    } catch {
      // ignore
    }
  };

  // Beyond Compare clean instant transfer (zero visual blockers, zero lag)
  const triggerShiftAnimation = (_direction?: string, _lineNum?: number, _previewText?: string) => {};

  const [_activeGapState, setActiveGapState] = useState<{
    side: 'left' | 'right';
    afterLineNumber: number;
    rowOffset?: number;
    effectiveLineNumber?: number;
    targetInsertLine: number;
    chunk: DiffChunk | null;
  } | null>(null);

  const activeGapRef = useRef<{
    side: 'left' | 'right';
    afterLineNumber: number;
    rowOffset?: number;
    effectiveLineNumber?: number;
    targetInsertLine: number;
    chunk: DiffChunk | null;
  } | null>(null);

  // Global Unified Undo/Redo stack across entire application (Beyond Compare architecture)
  const globalHistoryRef = useRef<{ side: 'left' | 'right' }[]>([]);
  const globalRedoRef = useRef<{ side: 'left' | 'right' }[]>([]);

  const clearGapTargetDecorations = () => {
    activeGapRef.current = null;
    setActiveGapState(null);
    try {
      document.querySelectorAll('.diffx-active-gap-target').forEach((node: any) => {
        node.classList.remove('diffx-active-gap-target');
      });
      document.querySelectorAll('.diffx-gap-cursor-indicator').forEach((node: any) => {
        node.remove();
      });
      document.querySelectorAll('.diffx-gap-row-active').forEach((node: any) => {
        node.remove();
      });
      document.querySelectorAll('.diffx-gap-active').forEach((node: any) => {
        node.classList.remove('diffx-gap-active');
      });
    } catch {
      // ignore
    }
  };

  const updateGapCursorElement = (editorDom: HTMLElement | null, rowOffset: number) => {
    if (!editorDom) return;
    const vz = editorDom.querySelector('.diffx-active-gap-target') as HTMLElement | null;
    if (!vz) return;
    const rowHeight = 22;
    const cursorTop = rowOffset * rowHeight + 2;
    const cursorHeight = Math.max(14, rowHeight - 4);
    const cursorIndicator = vz.querySelector('.diffx-gap-cursor-indicator') as HTMLElement | null;
    if (cursorIndicator) {
      cursorIndicator.style.top = `${cursorTop}px`;
      cursorIndicator.style.height = `${cursorHeight}px`;
    }
    const rowActive = vz.querySelector('.diffx-gap-row-active') as HTMLElement | null;
    if (rowActive) {
      rowActive.style.top = `${rowOffset * rowHeight}px`;
      rowActive.style.height = `${rowHeight}px`;
    }
  };

  const isGapEventTarget = (target: HTMLElement | null): boolean => {
    if (!target) return false;
    if (
      target.classList?.contains('diffx-gap-gutter-arrow') ||
      target.closest?.('.diffx-gap-gutter-arrow')
    ) {
      return false;
    }
    return Boolean(
      target.classList?.contains('view-zone') ||
      target.classList?.contains('diagonal-fill') ||
      target.classList?.contains('ced-diagonal-fill') ||
      target.classList?.contains('diff-hidden-lines') ||
      target.classList?.contains('diffx-active-gap-target') ||
      target.classList?.contains('diffx-gap-cursor-indicator') ||
      target.classList?.contains('diffx-gap-row-active') ||
      target.closest?.('.view-zone') ||
      target.closest?.('.diagonal-fill') ||
      target.closest?.('.ced-diagonal-fill') ||
      target.closest?.('.diff-hidden-lines') ||
      target.closest?.('.diffx-active-gap-target') ||
      target.closest?.('.margin-view-zones')
    );
  };

  // Synchronize permanent Beyond Compare yellow gutter arrows for all diff alignment gaps (view zones)
  const syncGapGutterArrows = () => {
    if (!diffEditorRef.current) return;
    const origEditor = diffEditorRef.current.getOriginalEditor();
    const modEditor = diffEditorRef.current.getModifiedEditor();
    const origDom = origEditor?.getDomNode?.();
    const modDom = modEditor?.getDomNode?.();
    if (!origDom || !modDom) return;

    const chunks = canonicalChunksRef.current.length ? canonicalChunksRef.current : chunksRef.current;
    if (!chunks || chunks.length === 0) {
      origDom.querySelectorAll('.diffx-gap-gutter-arrow').forEach((el: any) => el.remove());
      modDom.querySelectorAll('.diffx-gap-gutter-arrow').forEach((el: any) => el.remove());
      return;
    }

    let rowHeight = 22;
    try {
      const optHeight = modEditor.getOption(66);
      if (optHeight && typeof optHeight === 'number') rowHeight = optHeight;
    } catch {
      rowHeight = 22;
    }

    const origMargin = (origDom.querySelector('.margin-view-zones') || origDom.querySelector('.margin')) as HTMLElement | null;
    const modMargin = (modDom.querySelector('.margin-view-zones') || modDom.querySelector('.margin')) as HTMLElement | null;

    const activeKeys = new Set<string>();

    chunks.forEach((chunk) => {
      // Case A: Right has gap (modifiedEnd === 0), Left has content (originalStart..originalEnd)
      // Unified single arrow with connecting guide bracket in Right margin
      if (chunk.modifiedEnd === 0 && chunk.originalStart > 0 && modMargin) {
        const topPx = origEditor.getTopForLineNumber(chunk.originalStart);
        const numRows = Math.max(1, chunk.originalEnd - chunk.originalStart + 1);
        const totalHeight = numRows * rowHeight;
        const arrowKey = `mod-gap-${chunk.id || chunk.originalStart}`;
        activeKeys.add(arrowKey);

        let chunkEl = modMargin.querySelector(`[data-arrow-key="${arrowKey}"]`) as HTMLElement | null;
        if (!chunkEl) {
          chunkEl = document.createElement('div');
          chunkEl.className = 'diffx-gap-gutter-chunk';
          chunkEl.setAttribute('data-arrow-key', arrowKey);
          chunkEl.title = numRows > 1
            ? `Copy empty space Right ⇦ Left (delete ${numRows} left lines)`
            : 'Copy empty space Right ⇦ Left (delete left line)';

          const onArrowClick = (e: Event) => {
            e.stopPropagation();
            e.preventDefault();
            handleCopyR2L(chunk);
          };
          chunkEl.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); }, true);
          chunkEl.addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); }, true);
          chunkEl.addEventListener('click', onArrowClick, true);

          if (numRows > 1) {
            const bracket = document.createElement('div');
            bracket.className = 'diffx-gap-bracket-line';
            chunkEl.appendChild(bracket);
          }

          const arrowIcon = document.createElement('div');
          arrowIcon.className = 'diffx-gap-gutter-arrow diffx-gap-gutter-arrow-right';
          chunkEl.appendChild(arrowIcon);

          modMargin.appendChild(chunkEl);
        }

        chunkEl.style.position = 'absolute';
        chunkEl.style.top = `${topPx}px`;
        chunkEl.style.height = `${totalHeight}px`;
        chunkEl.style.right = '2px';
        chunkEl.style.left = 'auto';
        chunkEl.style.width = '16px';
        chunkEl.style.display = 'block';
      }

      // Case B: Left has gap (originalEnd === 0), Right has content (modifiedStart..modifiedEnd)
      // Unified single arrow with connecting guide bracket in Left margin
      if (chunk.originalEnd === 0 && chunk.modifiedStart > 0 && origMargin) {
        const topPx = modEditor.getTopForLineNumber(chunk.modifiedStart);
        const numRows = Math.max(1, chunk.modifiedEnd - chunk.modifiedStart + 1);
        const totalHeight = numRows * rowHeight;
        const arrowKey = `orig-gap-${chunk.id || chunk.modifiedStart}`;
        activeKeys.add(arrowKey);

        let chunkEl = origMargin.querySelector(`[data-arrow-key="${arrowKey}"]`) as HTMLElement | null;
        if (!chunkEl) {
          chunkEl = document.createElement('div');
          chunkEl.className = 'diffx-gap-gutter-chunk';
          chunkEl.setAttribute('data-arrow-key', arrowKey);
          chunkEl.title = numRows > 1
            ? `Copy empty space Left ⇨ Right (delete ${numRows} right lines)`
            : 'Copy empty space Left ⇨ Right (delete right line)';

          const onArrowClick = (e: Event) => {
            e.stopPropagation();
            e.preventDefault();
            handleCopyL2R(chunk);
          };
          chunkEl.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); }, true);
          chunkEl.addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); }, true);
          chunkEl.addEventListener('click', onArrowClick, true);

          if (numRows > 1) {
            const bracket = document.createElement('div');
            bracket.className = 'diffx-gap-bracket-line';
            chunkEl.appendChild(bracket);
          }

          const arrowIcon = document.createElement('div');
          arrowIcon.className = 'diffx-gap-gutter-arrow diffx-gap-gutter-arrow-left';
          chunkEl.appendChild(arrowIcon);

          origMargin.appendChild(chunkEl);
        }

        chunkEl.style.position = 'absolute';
        chunkEl.style.top = `${topPx}px`;
        chunkEl.style.height = `${totalHeight}px`;
        chunkEl.style.right = '2px';
        chunkEl.style.left = 'auto';
        chunkEl.style.width = '16px';
        chunkEl.style.display = 'block';
      }
    });

    origDom.querySelectorAll('.diffx-gap-gutter-chunk, .diffx-gap-gutter-arrow').forEach((el: any) => {
      const key = el.getAttribute('data-arrow-key');
      if (key && !activeKeys.has(key)) el.remove();
      else if (!key && !el.closest('.diffx-gap-gutter-chunk')) el.remove();
    });
    modDom.querySelectorAll('.diffx-gap-gutter-chunk, .diffx-gap-gutter-arrow').forEach((el: any) => {
      const key = el.getAttribute('data-arrow-key');
      if (key && !activeKeys.has(key)) el.remove();
      else if (!key && !el.closest('.diffx-gap-gutter-chunk')) el.remove();
    });
  };

  // Handle click on diff alignment empty space (view zone / gap) to place cursor cleanly without document mutation
  const handleDiffGapClick = (
    targetEditor: any,
    side: 'left' | 'right',
    e: any,
    chunks: DiffChunk[]
  ): boolean => {
    try {
      const rawTarget = (e.target instanceof HTMLElement ? e.target : e.target?.element) as HTMLElement | null;
      if (!rawTarget) return false;

      // Don't intercept gutter copy arrows
      const isGlyphArrow =
        rawTarget.classList?.contains('diffx-glyph-copy-l2r') ||
        rawTarget.classList?.contains('diffx-line-copy-l2r') ||
        rawTarget.classList?.contains('diffx-glyph-copy-r2l') ||
        rawTarget.classList?.contains('diffx-line-copy-r2l') ||
        rawTarget.classList?.contains('diffx-gap-gutter-arrow') ||
        Boolean(rawTarget.closest?.('.diffx-glyph-copy-l2r')) ||
        Boolean(rawTarget.closest?.('.diffx-line-copy-l2r')) ||
        Boolean(rawTarget.closest?.('.diffx-glyph-copy-r2l')) ||
        Boolean(rawTarget.closest?.('.diffx-line-copy-r2l')) ||
        Boolean(rawTarget.closest?.('.diffx-gap-gutter-arrow'));

      if (isGlyphArrow) return false;

      const editorDom = targetEditor.getDomNode?.();
      if (!editorDom) return false;

      const clientY = e.clientY ?? e.event?.browserEvent?.clientY ?? 0;
      const clientX = e.clientX ?? e.event?.browserEvent?.clientX ?? 0;

      let vzTarget = rawTarget.classList?.contains('view-zone')
        ? rawTarget
        : ((rawTarget.closest?.('.view-zone') ||
            rawTarget.closest?.('.diff-hidden-lines') ||
            rawTarget.closest?.('.diagonal-fill') ||
            rawTarget.closest?.('.ced-diagonal-fill')) as HTMLElement | null);

      // Fallback coordinate search across all view zones in editorDom
      if (!vzTarget && clientY > 0) {
        const vzElements = Array.from(editorDom.querySelectorAll('.view-zone, .diagonal-fill, [monaco-view-zone]')) as HTMLElement[];
        for (const el of vzElements) {
          const rect = el.getBoundingClientRect();
          if (rect.height > 0 && clientY >= rect.top && clientY <= rect.bottom) {
            vzTarget = (el.closest('.view-zone') as HTMLElement) || el;
            break;
          }
        }
      }

      const targetType = e.target?.type;
      // Monaco MouseTargetType: 5 is GUTTER_VIEW_ZONE, 8 is CONTENT_VIEW_ZONE
      const isViewZoneType = targetType === 5 || targetType === 8;
      const hasViewZoneClass = isGapEventTarget(rawTarget) || Boolean(vzTarget);

      if (!isViewZoneType && !hasViewZoneClass) return false;

      // Prevent default and stop propagation across all event layers
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
      if (e.event?.browserEvent) {
        e.event.browserEvent.preventDefault?.();
        e.event.browserEvent.stopPropagation?.();
        e.event.browserEvent.stopImmediatePropagation?.();
      }

      clearGapTargetDecorations();
      editorDom.classList.add('diffx-gap-active');

      const model = targetEditor.getModel();
      if (!model) return false;
      const lineCount = model.getLineCount();

      let afterLineNumber: number | null = null;
      if (e.target?.detail?.afterLineNumber !== undefined) {
        afterLineNumber = e.target.detail.afterLineNumber;
      }

      // Check Monaco internal viewZones._zones map
      if (afterLineNumber === null) {
        const vzPart = targetEditor._view?.viewZones || targetEditor._viewZones;
        if (vzPart && vzPart._zones) {
          for (const k of Object.keys(vzPart._zones)) {
            const z = vzPart._zones[k];
            if (!z) continue;
            if (
              z.domNode?.domNode === vzTarget ||
              z.domNode?.domNode?.contains(vzTarget) ||
              z.delegate?.domNode === vzTarget ||
              z.delegate?.domNode?.contains(vzTarget)
            ) {
              afterLineNumber = z.delegate?.afterLineNumber ?? z.afterLineNumber;
              break;
            }
          }
        }
      }

      let rowHeight = 22;
      try {
        const optHeight = targetEditor.getOption(66);
        if (optHeight && typeof optHeight === 'number') rowHeight = optHeight;
      } catch {
        rowHeight = 22;
      }

      let vzTopPx = 0;
      let vzHeightPx = rowHeight;
      if (vzTarget) {
        vzTopPx = parseFloat(vzTarget.style.top || '0');
        vzHeightPx = vzTarget.offsetHeight || parseFloat(vzTarget.style.height || `${rowHeight}`);
      }

      if (afterLineNumber === null && vzTarget) {
        const approxLine = Math.max(0, Math.round(vzTopPx / rowHeight));
        afterLineNumber = Math.min(approxLine, lineCount);
      }

      const resolvedAfterLine = afterLineNumber !== null ? afterLineNumber : 0;
      const targetLine = Math.min(Math.max(1, resolvedAfterLine + 1), lineCount);

      // Locate corresponding diff chunk
      let matchedChunk = findChunkAtGap(chunks, resolvedAfterLine, side);
      if (!matchedChunk) {
        matchedChunk = chunks.find((c) =>
          side === 'left'
            ? c.originalStart === resolvedAfterLine || (c.originalEnd === 0 && Math.abs(c.originalStart - resolvedAfterLine) <= 1)
            : c.modifiedStart === resolvedAfterLine || (c.modifiedEnd === 0 && Math.abs(c.modifiedStart - resolvedAfterLine) <= 1)
        ) || null;
      }

      let rowOffset = 0;

      if (vzTarget) {
        vzTarget.classList.add('diffx-active-gap-target');
        const rect = vzTarget.getBoundingClientRect();
        const clickY = clientY > 0 ? Math.max(0, clientY - rect.top) : 0;
        const numRows = Math.max(1, Math.round(vzHeightPx / rowHeight));
        rowOffset = Math.max(0, Math.min(Math.floor(clickY / rowHeight), numRows - 1));

        const clickXInZone = clientX > 0 ? (clientX - rect.left) : 2;
        const cursorLeft = Math.max(2, clickXInZone);

        const cursorTop = rowOffset * rowHeight + 2;
        const cursorHeight = Math.max(14, rowHeight - 4);

        // Render blinking cursor caret inside the alignment gap
        let cursorIndicator = vzTarget.querySelector('.diffx-gap-cursor-indicator') as HTMLElement | null;
        if (!cursorIndicator) {
          cursorIndicator = document.createElement('div');
          cursorIndicator.className = 'diffx-gap-cursor-indicator';
          vzTarget.appendChild(cursorIndicator);
        }
        cursorIndicator.style.left = `${cursorLeft}px`;
        cursorIndicator.style.top = `${cursorTop}px`;
        cursorIndicator.style.height = `${cursorHeight}px`;
        cursorIndicator.style.display = 'block';

        // Render active line highlight row inside the alignment gap
        let activeRowHighlight = vzTarget.querySelector('.diffx-gap-row-active') as HTMLElement | null;
        if (!activeRowHighlight) {
          activeRowHighlight = document.createElement('div');
          activeRowHighlight.className = 'diffx-gap-row-active';
          vzTarget.appendChild(activeRowHighlight);
        }
        activeRowHighlight.style.top = `${rowOffset * rowHeight}px`;
        activeRowHighlight.style.height = `${rowHeight}px`;
        activeRowHighlight.style.display = 'block';
      }

      const effectiveLineNumber = resolvedAfterLine + rowOffset + 1;

      activeGapRef.current = {
        side,
        afterLineNumber: resolvedAfterLine,
        rowOffset,
        effectiveLineNumber,
        targetInsertLine: targetLine,
        chunk: matchedChunk,
      };
      setActiveGapState(activeGapRef.current);

      if (matchedChunk) {
        setActiveDiffChunk(matchedChunk);
      }

      // Beyond Compare zero-jump focus: focus the DOM container with preventScroll
      // NEVER call targetEditor.focus() here as Monaco would jump native cursor to line 2
      editorDom.focus({ preventScroll: true });
      setActiveFocusSide(side);
      setCursorLineNumber(effectiveLineNumber);
      onUpdateStatus(`Line ${effectiveLineNumber} (Empty Space) : Col 1`);
      syncGapGutterArrows();
      return true;
    } catch {
      // non-fatal
    }
    return false;
  };

  // Beyond Compare clean gap insertion: inserts text as new lines into alignment gaps without merging into existing text
  const insertIntoActiveGap = (editor: any, side: 'left' | 'right', textToInsert: string): boolean => {
    if (!activeGapRef.current || activeGapRef.current.side !== side) return false;
    const model = editor.getModel();
    if (!model) return false;

    const lineCount = model.getLineCount();
    const afterLine = activeGapRef.current.afterLineNumber;
    const cleanText = textToInsert.endsWith('\n') ? textToInsert : textToInsert + '\n';

    // Synchronously collapse view zones in target editor BEFORE model modification to prevent any jerk
    collapseEditorGapViewZones(editor, afterLine);

    if (afterLine === 0 || lineCount === 0) {
      const range = {
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: 1,
      };
      model.pushEditOperations([], [{ range, text: cleanText }], () => null);
    } else if (afterLine >= lineCount) {
      const lastCol = model.getLineMaxColumn(lineCount);
      const range = {
        startLineNumber: lineCount,
        startColumn: lastCol,
        endLineNumber: lineCount,
        endColumn: lastCol,
      };
      model.pushEditOperations([], [{ range, text: '\n' + textToInsert.replace(/\n$/, '') }], () => null);
    } else {
      const targetLine = afterLine + 1;
      const range = {
        startLineNumber: targetLine,
        startColumn: 1,
        endLineNumber: targetLine,
        endColumn: 1,
      };
      model.pushEditOperations([], [{ range, text: cleanText }], () => null);
    }

    if (side === 'left') {
      leftContentRef.current = model.getValue();
      setLeftDirty(true);
    } else {
      rightContentRef.current = model.getValue();
      setRightDirty(true);
    }

    const insertedLineCount = cleanText.split('\n').length - 1;
    const targetStart = Math.min(afterLine + 1, model.getLineCount());
    const targetEnd = Math.min(targetStart + insertedLineCount - 1, model.getLineCount());

    activeGapRef.current = null;
    clearGapTargetDecorations();
    collapseEditorGapViewZones(editor, afterLine);

    flashCopiedHighlight(side, targetStart, targetEnd, false);
    editor.setPosition({ lineNumber: targetEnd, column: model.getLineMaxColumn(targetEnd) });
    editor.focus();
    onUpdateStatus(`Inserted ${insertedLineCount} line(s) into alignment gap cleanly`);
    return true;
  };

  // View Filter: All (*), Diffs (≠), Same (=)
  const applyViewFilter = (filter: 'all' | 'diffs' | 'same', chunks: DiffChunk[] = canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks) => {
    if (!diffEditorRef.current) return;
    try {
      const origEditor = diffEditorRef.current.getOriginalEditor();
      const modEditor = diffEditorRef.current.getModifiedEditor();

      // Disable Monaco's incomplete built-in hideUnchangedRegions in favor of deterministic Beyond Compare setHiddenAreas
      diffEditorRef.current.updateOptions({
        hideUnchangedRegions: { enabled: false },
      });

      if (filter === 'all') {
        origEditor.setHiddenAreas([]);
        modEditor.setHiddenAreas([]);
      } else if (filter === 'diffs') {
        const origModel = origEditor.getModel();
        const modModel = modEditor.getModel();
        const origLines = origModel ? origModel.getLineCount() : 0;
        const modLines = modModel ? modModel.getLineCount() : 0;

        const leftHidden = computeUnchangedRanges(chunks, origLines, 'left', 2);
        const rightHidden = computeUnchangedRanges(chunks, modLines, 'right', 2);

        origEditor.setHiddenAreas(leftHidden);
        modEditor.setHiddenAreas(rightHidden);
      } else if (filter === 'same') {
        const leftHidden = computeDiffRanges(chunks, 'left');
        const rightHidden = computeDiffRanges(chunks, 'right');

        origEditor.setHiddenAreas(leftHidden);
        modEditor.setHiddenAreas(rightHidden);
      }
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    applyViewFilter(activeFilter, canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks);
  }, [activeFilter, diffChunks]);

  // Auto-detect format whenever paths change
  useEffect(() => {
    const candidatePath = leftPath || rightPath;
    if (candidatePath) {
      const detected = detectFormatFromPath(candidatePath);
      setFormat(detected);
    }
  }, [leftPath, rightPath]);

  // Load files whenever paths change
  useEffect(() => {
    if (leftPath || rightPath) {
      loadFiles();
    } else {
      setLeftData(null);
      setRightData(null);
      setLeftInitialContent('');
      setRightInitialContent('');
      leftContentRef.current = '';
      rightContentRef.current = '';
      setDiffResult(null);
    }
  }, [leftPath, rightPath]);

  const handleTogglePreFormat = (enabled: boolean) => {
    setPreFormatStructure(enabled);
    let leftTxt = rawLeftContentRef.current;
    let rightTxt = rawRightContentRef.current;
    if (!leftTxt && !rightTxt) return;

    if (enabled) {
      const lRes = formatIntelligentContent(leftTxt, leftPath);
      const rRes = formatIntelligentContent(rightTxt, rightPath);
      if (lRes.wasFormatted) leftTxt = lRes.formatted;
      if (rRes.wasFormatted) rightTxt = rRes.formatted;
      const badge =
        lRes.description !== 'Plain Text'
          ? lRes.description
          : rRes.description !== 'Plain Text'
          ? rRes.description
          : '';
      setDetectedFormatBadge(badge);
      onUpdateStatus(badge ? `Intelligent Structure applied: ${badge}` : 'Auto-Structure / Pretty Print enabled');
    } else {
      setDetectedFormatBadge('');
      onUpdateStatus('Reverted to raw unformatted content');
    }

    setLeftInitialContent(leftTxt);
    setRightInitialContent(rightTxt);
    leftContentRef.current = leftTxt;
    rightContentRef.current = rightTxt;

    if (diffEditorRef.current) {
      try {
        const origEd = diffEditorRef.current.getOriginalEditor();
        const modEd = diffEditorRef.current.getModifiedEditor();
        if (origEd?.getModel()) origEd.setValue(leftTxt);
        if (modEd?.getModel()) modEd.setValue(rightTxt);
      } catch {
        // non-fatal
      }
    }

    setTotalLineCount(Math.max(1, leftTxt.split('\n').length, rightTxt.split('\n').length));
    if (leftTxt && rightTxt) {
      const activeFmt = detectFormatFromContent(leftTxt || rightTxt, leftPath || rightPath);
      setFormat(activeFmt);
      runStructuredDiff(leftTxt, rightTxt, activeFmt);
    }
    onUpdateStatus(enabled ? 'Enabled Auto-Structure (structured)' : 'Disabled Auto-Structure (raw format)');
  };

  const loadFiles = async () => {
    setIsLoading(true);
    setLoadError(null);
    onUpdateStatus('Loading config file contents...');

    try {
      if (window.diffxAPI) {
        let leftRes: FileContentResult | null = null;
        let rightRes: FileContentResult | null = null;

        if (leftPath) {
          if (leftPath.startsWith('clipboard://')) {
            const content = rawLeftContentRef.current || leftContentRef.current || '';
            leftRes = {
              path: leftPath,
              content,
              encoding: 'utf-8',
              size: content.length,
              mtime: Date.now(),
              isTruncated: false,
              hash: '',
            };
            setLeftData(leftRes);
          } else {
            leftRes = await window.diffxAPI.readFile(leftPath, undefined, 'left');
            setLeftData(leftRes);
            rawLeftContentRef.current = leftRes.content;
          }
        } else {
          setLeftData(null);
          rawLeftContentRef.current = '';
        }

        if (rightPath) {
          if (rightPath.startsWith('clipboard://')) {
            const content = rawRightContentRef.current || rightContentRef.current || '';
            rightRes = {
              path: rightPath,
              content,
              encoding: 'utf-8',
              size: content.length,
              mtime: Date.now(),
              isTruncated: false,
              hash: '',
            };
            setRightData(rightRes);
          } else {
            rightRes = await window.diffxAPI.readFile(rightPath, undefined, 'right');
            setRightData(rightRes);
            rawRightContentRef.current = rightRes.content;
          }
        } else {
          setRightData(null);
          rawRightContentRef.current = '';
        }

        let leftTxt = leftRes?.content || '';
        let rightTxt = rightRes?.content || '';

        const detFormat = detectFormatFromContent(leftTxt || rightTxt, leftPath || rightPath);
        setFormat(detFormat);

        if (preFormatStructure) {
          const lRes = formatIntelligentContent(leftTxt, leftPath);
          const rRes = formatIntelligentContent(rightTxt, rightPath);
          if (lRes.wasFormatted) leftTxt = lRes.formatted;
          if (rRes.wasFormatted) rightTxt = rRes.formatted;
          const badge =
            lRes.description !== 'Plain Text'
              ? lRes.description
              : rRes.description !== 'Plain Text'
              ? rRes.description
              : '';
          setDetectedFormatBadge(badge);
        } else {
          setDetectedFormatBadge('');
        }

        setLeftInitialContent(leftTxt);
        setRightInitialContent(rightTxt);
        leftContentRef.current = leftTxt;
        rightContentRef.current = rightTxt;
        setLeftDirty(false);
        setRightDirty(false);

        setTotalLineCount(Math.max(1, leftTxt.split('\n').length, rightTxt.split('\n').length));

        // Run structured comparison
        if (leftTxt && rightTxt) {
          runStructuredDiff(leftTxt, rightTxt, detFormat);
        } else {
          setDiffResult(null);
        }

        onUpdateStatus('Config files loaded');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setLoadError(`Failed to load config files: ${msg}`);
      onUpdateStatus('Error loading config files');
    } finally {
      setIsLoading(false);
    }
  };

  const runStructuredDiff = (
    leftTxt: string,
    rightTxt: string,
    activeFormat: StructuredFormat
  ) => {
    if (leftTxt.length + rightTxt.length > 250000 && !showInspector) {
      setDiffResult(null);
      setLoadError(null);
      onUpdateStatus('Config files loaded (large-file fast mode)');
      return;
    }

    const ignoreKeys = ignoreKeysInput
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    const request: StructuredDiffRequest = {
      leftContent: leftTxt,
      rightContent: rightTxt,
      format: activeFormat,
      ignoreKeys,
      filterKubernetesNoise: filterKubernetes,
    };

    const res = compareStructuredData(request);
    setDiffResult(res);

    if (res.parseError) {
      setLoadError(res.parseError);
      onUpdateStatus(`Parse warning: ${res.parseError}`);
    } else {
      setLoadError(null);
      onUpdateStatus(
        res.identical
          ? `${activeFormat.toUpperCase()} entities are semantically identical`
          : `${res.items.length} semantic changes detected`
      );
    }
  };

  const handlePasteOrEditSide = async (side: 'left' | 'right', mode: 'paste' | 'blank', directText?: string) => {
    let text = directText ?? '';
    if (mode === 'paste' && directText === undefined) {
      try {
        text = await navigator.clipboard.readText();
      } catch {
        text = '';
      }
    }
    const formattedRes = preFormatStructure && text ? formatIntelligentContent(text) : null;
    const finalTxt = formattedRes?.wasFormatted ? formattedRes.formatted : text;

    if (side === 'left') {
      rawLeftContentRef.current = text;
      leftContentRef.current = finalTxt;
      setLeftInitialContent(finalTxt);
      setLeftDirty(false);
      onSetLeftPath('clipboard://left');
      if (!rightPath) onSetRightPath('clipboard://right');
    } else {
      rawRightContentRef.current = text;
      rightContentRef.current = finalTxt;
      setRightInitialContent(finalTxt);
      setRightDirty(false);
      onSetRightPath('clipboard://right');
      if (!leftPath) onSetLeftPath('clipboard://left');
    }
    if (formattedRes && formattedRes.description !== 'Plain Text') {
      setDetectedFormatBadge(formattedRes.description);
    }
    onUpdateStatus(text ? `Pasted config into ${side === 'left' ? 'Left' : 'Right'} pane` : `Opened editable ${side === 'left' ? 'Left' : 'Right'} pane`);
  };

  const handlePickLeft = async () => {
    if (window.diffxAPI) {
      const selected = await window.diffxAPI.selectFile(leftPath, 'left');
      if (selected) {
        onSetLeftPath(selected);
      }
    }
  };

  const handlePickRight = async () => {
    if (window.diffxAPI) {
      const selected = await window.diffxAPI.selectFile(rightPath, 'right');
      if (selected) {
        onSetRightPath(selected);
      }
    }
  };

  const handleSwap = () => {
    const tempP = leftPath;
    onSetLeftPath(rightPath);
    onSetRightPath(tempP);
  };

  // Re-run semantic diff whenever format or noise filter or editor edits change
  useEffect(() => {
    if (leftContentRef.current && rightContentRef.current) {
      runStructuredDiff(leftContentRef.current, rightContentRef.current, format);
    }
  }, [format, filterKubernetes, ignoreKeysInput]);

  // Update line details when cursor moves or content updates
  const updateLineDetails = (lineNum: number, side: 'left' | 'right' = activeFocusSide) => {
    setCursorLineNumber(lineNum);
    if (!diffEditorRef.current) return;
    try {
      const origModel = diffEditorRef.current.getOriginalEditor().getModel();
      const modModel = diffEditorRef.current.getModifiedEditor().getModel();
      const currentChunks = canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks;
      const aligned = getAlignedLineNumbers(currentChunks, lineNum, side);

      setInspectionLeftLine(aligned.leftLineNumber);
      setInspectionRightLine(aligned.rightLineNumber);

      if (aligned.leftLineNumber !== null && origModel && aligned.leftLineNumber <= origModel.getLineCount()) {
        setActiveLeftLineText(origModel.getLineContent(aligned.leftLineNumber));
      } else {
        setActiveLeftLineText('');
      }

      if (aligned.rightLineNumber !== null && modModel && aligned.rightLineNumber <= modModel.getLineCount()) {
        setActiveRightLineText(modModel.getLineContent(aligned.rightLineNumber));
      } else {
        setActiveRightLineText('');
      }

      const chunk = findChunkAtLine(currentChunks, lineNum, side) ||
                    (aligned.leftLineNumber ? findChunkAtLine(currentChunks, aligned.leftLineNumber, 'left') : null) ||
                    (aligned.rightLineNumber ? findChunkAtLine(currentChunks, aligned.rightLineNumber, 'right') : null);
      setActiveDiffChunk(chunk);
    } catch {
      // non-fatal
    }
  };

  // Update Gutter Arrow Icons for each diff chunk (Beyond Compare Style)
  const updateGutterDecorations = (
    _incomingChunks?: DiffChunk[],
    currentSelection: { side: 'left' | 'right'; startLine: number; endLine: number } | null = activeSelection
  ) => {
    if (!diffEditorRef.current) return;
    try {
      const origEditor = diffEditorRef.current.getOriginalEditor();
      const modEditor = diffEditorRef.current.getModifiedEditor();
      const lineChanges = diffEditorRef.current.getLineChanges();
      const chunks = normalizeLineChanges(lineChanges, origEditor?.getModel(), modEditor?.getModel());
      if (activeFilter === 'all' || !canonicalChunksRef.current.length) {
        canonicalChunksRef.current = chunks;
        setDiffChunks(chunks);
      } else {
        setDiffChunks(canonicalChunksRef.current);
      }

      const newLeftDecs: any[] = [];
      const newRightDecs: any[] = [];

      // 1. Render clean gutter arrow for each line in difference chunks (enabling per-line transfer)
      //    and blue line highlights for indentation/whitespace-only differences
      const activeList = canonicalChunksRef.current.length ? canonicalChunksRef.current : chunks;
      for (const chunk of activeList) {
        if (chunk.isWhitespaceOnly) {
          if (chunk.originalStart > 0 && chunk.originalEnd >= chunk.originalStart) {
            newLeftDecs.push({
              range: {
                startLineNumber: chunk.originalStart,
                startColumn: 1,
                endLineNumber: chunk.originalEnd,
                endColumn: 1,
              },
              options: {
                isWholeLine: true,
                className: 'diffx-whitespace-diff-line',
              },
            });
          }
          if (chunk.modifiedStart > 0 && chunk.modifiedEnd >= chunk.modifiedStart) {
            newRightDecs.push({
              range: {
                startLineNumber: chunk.modifiedStart,
                startColumn: 1,
                endLineNumber: chunk.modifiedEnd,
                endColumn: 1,
              },
              options: {
                isWholeLine: true,
                className: 'diffx-whitespace-diff-line',
              },
            });
          }
        }
        if (chunk.originalStart > 0 && chunk.originalEnd >= chunk.originalStart) {
          for (let l = chunk.originalStart; l <= chunk.originalEnd; l++) {
            if (currentSelection && currentSelection.side === 'left') {
              if (l >= currentSelection.startLine && l <= currentSelection.endLine) {
                continue;
              }
            }
            const isFirst = l === chunk.originalStart;
            newLeftDecs.push({
              range: {
                startLineNumber: l,
                startColumn: 1,
                endLineNumber: l,
                endColumn: 1,
              },
              options: {
                isWholeLine: false,
                linesDecorationsClassName: isFirst ? 'diffx-line-copy-l2r' : 'diffx-chunk-bracket-line',
                linesDecorationsHoverMessage: isFirst
                  ? { value: `**⇨ Copy Line ${l} to Right**` }
                  : undefined,
              },
            });
          }
        }

        if (chunk.modifiedStart > 0 && chunk.modifiedEnd >= chunk.modifiedStart) {
          for (let l = chunk.modifiedStart; l <= chunk.modifiedEnd; l++) {
            if (currentSelection && currentSelection.side === 'right') {
              if (l >= currentSelection.startLine && l <= currentSelection.endLine) {
                continue;
              }
            }
            const isFirst = l === chunk.modifiedStart;
            newRightDecs.push({
              range: {
                startLineNumber: l,
                startColumn: 1,
                endLineNumber: l,
                endColumn: 1,
              },
              options: {
                isWholeLine: false,
                linesDecorationsClassName: isFirst ? 'diffx-line-copy-r2l' : 'diffx-chunk-bracket-line',
                linesDecorationsHoverMessage: isFirst
                  ? { value: `**⇦ Copy Line ${l} to Left**` }
                  : undefined,
              },
            });
          }
        }
      }

      // 2. If user has actively selected specific line(s), highlight the selected lines & place a single arrow at the start
      if (currentSelection && currentSelection.side === 'left') {
        const origModel = origEditor.getModel();
        const maxCol = origModel ? origModel.getLineMaxColumn(currentSelection.endLine) : 1;
        // Selection highlight across the entire range
        newLeftDecs.push({
          range: {
            startLineNumber: currentSelection.startLine,
            startColumn: 1,
            endLineNumber: currentSelection.endLine,
            endColumn: maxCol,
          },
          options: {
            isWholeLine: true,
            className: 'diffx-active-selection-range',
          },
        });
        // Single gutter arrow on the first line ONLY (never repeated across every line!)
        newLeftDecs.push({
          range: {
            startLineNumber: currentSelection.startLine,
            startColumn: 1,
            endLineNumber: currentSelection.startLine,
            endColumn: 1,
          },
          options: {
            isWholeLine: false,
            linesDecorationsClassName: 'diffx-line-copy-l2r',
            linesDecorationsHoverMessage: {
              value: `**⇨ Copy Selected Lines (${currentSelection.startLine}–${currentSelection.endLine}) to Right**`,
            },
          },
        });
      } else if (currentSelection && currentSelection.side === 'right') {
        const modModel = modEditor.getModel();
        const maxCol = modModel ? modModel.getLineMaxColumn(currentSelection.endLine) : 1;
        // Selection highlight across the entire range
        newRightDecs.push({
          range: {
            startLineNumber: currentSelection.startLine,
            startColumn: 1,
            endLineNumber: currentSelection.endLine,
            endColumn: maxCol,
          },
          options: {
            isWholeLine: true,
            className: 'diffx-active-selection-range',
          },
        });
        // Single gutter arrow on the first line ONLY (never repeated across every line!)
        newRightDecs.push({
          range: {
            startLineNumber: currentSelection.startLine,
            startColumn: 1,
            endLineNumber: currentSelection.startLine,
            endColumn: 1,
          },
          options: {
            isWholeLine: false,
            linesDecorationsClassName: 'diffx-line-copy-r2l',
            linesDecorationsHoverMessage: {
              value: `**⇦ Copy Selected Lines (${currentSelection.startLine}–${currentSelection.endLine}) to Left**`,
            },
          },
        });
      }

      // 3. Apply clean bold-red inline text decorations to differing character slices (no boxy outlines)
      const { leftInlineDecs, rightInlineDecs } = buildInlineDiffDecorations(
        lineChanges,
        origEditor.getModel(),
        modEditor.getModel()
      );
      newLeftDecs.push(...leftInlineDecs);
      newRightDecs.push(...rightInlineDecs);

      leftDecorationsRef.current = origEditor.deltaDecorations(leftDecorationsRef.current, newLeftDecs);
      rightDecorationsRef.current = modEditor.deltaDecorations(rightDecorationsRef.current, newRightDecs);
      syncGapGutterArrows();
    } catch {
      // non-fatal
    }
  };

  // Monaco Diff Editor Mounting
  const handleEditorDidMount = (editor: any) => {
    diffEditorRef.current = editor;

    try {
      const origEditor = editor.getOriginalEditor();
      const modEditor = editor.getModifiedEditor();

      // Explicitly configure line decorations width and glyph margin on both panes
      origEditor.updateOptions({ stickyScroll: { enabled: false }, glyphMargin: true, lineDecorationsWidth: 8, folding: false });
      modEditor.updateOptions({ stickyScroll: { enabled: false }, glyphMargin: true, lineDecorationsWidth: 8, folding: false });

      // Track active focus side
      origEditor.onDidFocusEditorText(() => setActiveFocusSide('left'));
      modEditor.onDidFocusEditorText(() => setActiveFocusSide('right'));

      origEditor.onDidChangeViewZones(syncGapGutterArrows);
      modEditor.onDidChangeViewZones(syncGapGutterArrows);
      origEditor.onDidScrollChange(syncGapGutterArrows);
      modEditor.onDidScrollChange(syncGapGutterArrows);

      editor.onDidUpdateDiff(() => {
        const lineChanges = editor.getLineChanges();
        const chunks = normalizeLineChanges(lineChanges, origEditor.getModel(), modEditor.getModel());
        if (activeFilter === 'all' || !canonicalChunksRef.current.length) {
          canonicalChunksRef.current = chunks;
        }
        const lCount = origEditor.getModel()?.getLineCount() || 1;
        const rCount = modEditor.getModel()?.getLineCount() || 1;
        setTotalLineCount(Math.max(1, lCount, rCount));
        updateGutterDecorations();
      });

      // Trigger initial decoration pass in case initial diff completed prior to listener attach
      updateGutterDecorations();

      // Right Editor Listeners
      modEditor.onDidChangeModelContent((e: any) => {
        if (!e?.isUndoing && !e?.isRedoing) {
          globalHistoryRef.current.push({ side: 'right' });
          globalRedoRef.current = [];
        }
        const val = modEditor.getValue();
        rightContentRef.current = val;
        setRightDirty(val !== (rightData?.content ?? ''));
        const pos = modEditor.getPosition();
        if (pos) updateLineDetails(pos.lineNumber, 'right');
        const lLines = origEditor.getModel()?.getLineCount() || 1;
        const rLines = modEditor.getModel()?.getLineCount() || 1;
        setTotalLineCount(Math.max(1, lLines, rLines));
      });

      modEditor.onDidChangeCursorPosition((e: any) => {
        setActiveFocusSide('right');
        updateLineDetails(e.position.lineNumber, 'right');
      });

      modEditor.onDidChangeCursorSelection((e: any) => {
        const sel = e.selection;
        if (sel && !sel.isEmpty() && sel.endLineNumber >= sel.startLineNumber) {
          const modModel = modEditor.getModel();
          const txt = modModel ? modModel.getValueInRange(sel) : '';
          const newSel = {
            side: 'right' as const,
            startLine: sel.startLineNumber,
            endLine: sel.endLineNumber,
            text: txt,
          };
          activeSelectionRef.current = newSel;
          setActiveSelection(newSel);
          updateGutterDecorations(canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks, newSel);
        } else {
          activeSelectionRef.current = null;
          setActiveSelection(null);
          updateGutterDecorations(canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks, null);
        }
      });

      // Paste listener for right editor: zero-jump native paste & trigger flash animation
      modEditor.onDidPaste((e: any) => {
        const pasteRange = e.range;
        if (!pasteRange) return;
        const startLine = pasteRange.startLineNumber;
        const endLine = pasteRange.endLineNumber;

        // Proactively collapse any stale gap viewzones at or around this pasted line
        collapseEditorGapViewZones(modEditor, startLine - 1);
        collapseEditorGapViewZones(modEditor, startLine);

        flashCopiedHighlight('right', startLine, endLine);
        onUpdateStatus('Pasted content cleanly without jumping');
      });

      // Keydown listener for right editor: clean gap paste (Ctrl+V) & typing into gaps without text merging
      modEditor.onKeyDown(async (e: any) => {
        if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyV' || e.browserEvent?.key === 'v')) {
          if (activeGapRef.current && activeGapRef.current.side === 'right') {
            e.preventDefault();
            e.stopPropagation();
            try {
              const clipText = await navigator.clipboard.readText();
              if (clipText) {
                insertIntoActiveGap(modEditor, 'right', clipText);
              }
            } catch {
              // fallback
            }
            return;
          }
          clearGapTargetDecorations();
          const pos = modEditor.getPosition();
          if (pos) {
            collapseEditorGapViewZones(modEditor, pos.lineNumber - 1);
            collapseEditorGapViewZones(modEditor, pos.lineNumber);
          }
        } else if (activeGapRef.current && activeGapRef.current.side === 'right') {
          if (e.code === 'ArrowUp' || e.browserEvent?.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            const curOffset = activeGapRef.current.rowOffset ?? 0;
            if (curOffset > 0) {
              activeGapRef.current.rowOffset = curOffset - 1;
              const effLine = activeGapRef.current.afterLineNumber + activeGapRef.current.rowOffset + 1;
              activeGapRef.current.effectiveLineNumber = effLine;
              setCursorLineNumber(effLine);
              onUpdateStatus(`Line ${effLine} (Empty Space) : Col 1`);
              updateGapCursorElement(modDom, activeGapRef.current.rowOffset);
            } else {
              const targetLine = Math.max(1, activeGapRef.current.afterLineNumber);
              clearGapTargetDecorations();
              modEditor.setPosition({ lineNumber: targetLine, column: modEditor.getModel()?.getLineMaxColumn(targetLine) || 1 });
              modEditor.focus();
            }
            return;
          } else if (e.code === 'ArrowDown' || e.browserEvent?.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            const curOffset = activeGapRef.current.rowOffset ?? 0;
            const vz = modDom?.querySelector('.diffx-active-gap-target') as HTMLElement | null;
            const vzHeight = vz ? vz.offsetHeight : 22;
            const numRows = Math.max(1, Math.round(vzHeight / 22));
            if (curOffset < numRows - 1) {
              activeGapRef.current.rowOffset = curOffset + 1;
              const effLine = activeGapRef.current.afterLineNumber + activeGapRef.current.rowOffset + 1;
              activeGapRef.current.effectiveLineNumber = effLine;
              setCursorLineNumber(effLine);
              onUpdateStatus(`Line ${effLine} (Empty Space) : Col 1`);
              updateGapCursorElement(modDom, activeGapRef.current.rowOffset);
            } else {
              const targetLine = Math.min(modEditor.getModel()?.getLineCount() || 1, activeGapRef.current.afterLineNumber + 1);
              clearGapTargetDecorations();
              modEditor.setPosition({ lineNumber: targetLine, column: 1 });
              modEditor.focus();
            }
            return;
          } else if (e.code === 'Enter' || e.browserEvent?.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            insertIntoActiveGap(modEditor, 'right', '\n');
          } else if (
            e.browserEvent &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.altKey &&
            e.browserEvent.key &&
            e.browserEvent.key.length === 1
          ) {
            e.preventDefault();
            e.stopPropagation();
            insertIntoActiveGap(modEditor, 'right', e.browserEvent.key);
          } else if (e.code === 'Escape' || e.code === 'Backspace') {
            clearGapTargetDecorations();
          }
        }
      });

      // DOM capture paste listener for right editor (handles mouse right-click paste)
      const modDom = modEditor.getDomNode();
      if (modDom) {
        modDom.tabIndex = -1;
        modDom.addEventListener('paste', (e: ClipboardEvent) => {
          if (activeGapRef.current && activeGapRef.current.side === 'right') {
            const clipText = e.clipboardData?.getData('text/plain');
            if (clipText) {
              e.preventDefault();
              e.stopPropagation();
              insertIntoActiveGap(modEditor, 'right', clipText);
            }
          }
        }, true);
      }

      // DOM capture pointerdown/mousedown listeners: intercepts clicks on alignment gaps before Monaco's pointer dispatch
      // Completely eliminates Monaco's cursor snap and prevents any jerk/jump to line 1 or 2
      const onModDomPointer = (e: any) => {
        const target = (e.target instanceof HTMLElement ? e.target : e.target?.element) as HTMLElement | null;
        const clientY = e.clientY ?? 0;
        let isGap = isGapEventTarget(target);
        if (!isGap && clientY > 0 && modDom) {
          const vzElements = Array.from(modDom.querySelectorAll('.view-zone, .diagonal-fill, [monaco-view-zone]')) as HTMLElement[];
          for (const el of vzElements) {
            const rect = el.getBoundingClientRect();
            if (rect.height > 0 && clientY >= rect.top && clientY <= rect.bottom) {
              isGap = true;
              break;
            }
          }
        }

        if (isGap) {
          e.preventDefault?.();
          e.stopPropagation?.();
          e.stopImmediatePropagation?.();
          handleDiffGapClick(modEditor, 'right', e, chunksRef.current);
        } else if (
          target &&
          !target.classList?.contains('diffx-gap-gutter-arrow') &&
          !target.closest?.('.diffx-gap-gutter-arrow')
        ) {
          clearGapTargetDecorations();
        }
      };

      if (modDom) {
        modDom.addEventListener('pointerdown', onModDomPointer, true);
        modDom.addEventListener('mousedown', onModDomPointer, true);
      }

      // Paste listener for left editor: zero-jump native paste & trigger flash animation
      origEditor.onDidPaste((e: any) => {
        const pasteRange = e.range;
        if (!pasteRange) return;
        const startLine = pasteRange.startLineNumber;
        const endLine = pasteRange.endLineNumber;

        // Proactively collapse any stale gap viewzones at or around this pasted line
        collapseEditorGapViewZones(origEditor, startLine - 1);
        collapseEditorGapViewZones(origEditor, startLine);

        flashCopiedHighlight('left', startLine, endLine);
        onUpdateStatus('Pasted content cleanly without jumping');
      });

      // Keydown listener for left editor: clean gap paste (Ctrl+V) & typing into gaps without text merging
      origEditor.onKeyDown(async (e: any) => {
        if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyV' || e.browserEvent?.key === 'v')) {
          if (activeGapRef.current && activeGapRef.current.side === 'left') {
            e.preventDefault();
            e.stopPropagation();
            try {
              const clipText = await navigator.clipboard.readText();
              if (clipText) {
                insertIntoActiveGap(origEditor, 'left', clipText);
              }
            } catch {
              // fallback
            }
            return;
          }
          clearGapTargetDecorations();
          const pos = origEditor.getPosition();
          if (pos) {
            collapseEditorGapViewZones(origEditor, pos.lineNumber - 1);
            collapseEditorGapViewZones(origEditor, pos.lineNumber);
          }
        } else if (activeGapRef.current && activeGapRef.current.side === 'left') {
          if (e.code === 'ArrowUp' || e.browserEvent?.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            const curOffset = activeGapRef.current.rowOffset ?? 0;
            if (curOffset > 0) {
              activeGapRef.current.rowOffset = curOffset - 1;
              const effLine = activeGapRef.current.afterLineNumber + activeGapRef.current.rowOffset + 1;
              activeGapRef.current.effectiveLineNumber = effLine;
              setCursorLineNumber(effLine);
              onUpdateStatus(`Line ${effLine} (Empty Space) : Col 1`);
              updateGapCursorElement(origDom, activeGapRef.current.rowOffset);
            } else {
              const targetLine = Math.max(1, activeGapRef.current.afterLineNumber);
              clearGapTargetDecorations();
              origEditor.setPosition({ lineNumber: targetLine, column: origEditor.getModel()?.getLineMaxColumn(targetLine) || 1 });
              origEditor.focus();
            }
            return;
          } else if (e.code === 'ArrowDown' || e.browserEvent?.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            const curOffset = activeGapRef.current.rowOffset ?? 0;
            const vz = origDom?.querySelector('.diffx-active-gap-target') as HTMLElement | null;
            const vzHeight = vz ? vz.offsetHeight : 22;
            const numRows = Math.max(1, Math.round(vzHeight / 22));
            if (curOffset < numRows - 1) {
              activeGapRef.current.rowOffset = curOffset + 1;
              const effLine = activeGapRef.current.afterLineNumber + activeGapRef.current.rowOffset + 1;
              activeGapRef.current.effectiveLineNumber = effLine;
              setCursorLineNumber(effLine);
              onUpdateStatus(`Line ${effLine} (Empty Space) : Col 1`);
              updateGapCursorElement(origDom, activeGapRef.current.rowOffset);
            } else {
              const targetLine = Math.min(origEditor.getModel()?.getLineCount() || 1, activeGapRef.current.afterLineNumber + 1);
              clearGapTargetDecorations();
              origEditor.setPosition({ lineNumber: targetLine, column: 1 });
              origEditor.focus();
            }
            return;
          } else if (e.code === 'Enter' || e.browserEvent?.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            insertIntoActiveGap(origEditor, 'left', '\n');
          } else if (
            e.browserEvent &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.altKey &&
            e.browserEvent.key &&
            e.browserEvent.key.length === 1
          ) {
            e.preventDefault();
            e.stopPropagation();
            insertIntoActiveGap(origEditor, 'left', e.browserEvent.key);
          } else if (e.code === 'Escape' || e.code === 'Backspace') {
            clearGapTargetDecorations();
          }
        }
      });

      // DOM capture paste listener for left editor (handles mouse right-click paste)
      const origDom = origEditor.getDomNode();
      if (origDom) {
        origDom.tabIndex = -1;
        origDom.addEventListener('paste', (e: ClipboardEvent) => {
          if (activeGapRef.current && activeGapRef.current.side === 'left') {
            const clipText = e.clipboardData?.getData('text/plain');
            if (clipText) {
              e.preventDefault();
              e.stopPropagation();
              insertIntoActiveGap(origEditor, 'left', clipText);
            }
          }
        }, true);
      }

      // DOM capture pointerdown/mousedown listeners: intercepts clicks on alignment gaps before Monaco's pointer dispatch
      // Completely eliminates Monaco's cursor snap and prevents any jerk/jump to line 1 or 2
      const onOrigDomPointer = (e: any) => {
        const target = (e.target instanceof HTMLElement ? e.target : e.target?.element) as HTMLElement | null;
        const clientY = e.clientY ?? 0;
        let isGap = isGapEventTarget(target);
        if (!isGap && clientY > 0 && origDom) {
          const vzElements = Array.from(origDom.querySelectorAll('.view-zone, .diagonal-fill, [monaco-view-zone]')) as HTMLElement[];
          for (const el of vzElements) {
            const rect = el.getBoundingClientRect();
            if (rect.height > 0 && clientY >= rect.top && clientY <= rect.bottom) {
              isGap = true;
              break;
            }
          }
        }

        if (isGap) {
          e.preventDefault?.();
          e.stopPropagation?.();
          e.stopImmediatePropagation?.();
          handleDiffGapClick(origEditor, 'left', e, chunksRef.current);
        } else if (
          target &&
          !target.classList?.contains('diffx-gap-gutter-arrow') &&
          !target.closest?.('.diffx-gap-gutter-arrow')
        ) {
          clearGapTargetDecorations();
        }
      };

      if (origDom) {
        origDom.addEventListener('pointerdown', onOrigDomPointer, true);
        origDom.addEventListener('mousedown', onOrigDomPointer, true);
      }

      // Unsuppress Monaco's view zones so Monaco doesn't force mouse-down suppression
      const unsuppressViewZones = (editor: any) => {
        try {
          const vzPart = editor._view?.viewZones || editor._viewZones;
          if (vzPart && vzPart._zones) {
            for (const k of Object.keys(vzPart._zones)) {
              const z = vzPart._zones[k];
              if (z?.delegate) {
                z.delegate.suppressMouseDown = false;
              }
            }
          }
        } catch {
          // ignore
        }
      };
      origEditor.onDidChangeViewZones(() => unsuppressViewZones(origEditor));
      modEditor.onDidChangeViewZones(() => unsuppressViewZones(modEditor));

      // Left Editor Listeners
      origEditor.onDidChangeModelContent((e: any) => {
        if (!e?.isUndoing && !e?.isRedoing) {
          globalHistoryRef.current.push({ side: 'left' });
          globalRedoRef.current = [];
        }
        const val = origEditor.getValue();
        leftContentRef.current = val;
        setLeftDirty(val !== (leftData?.content ?? ''));
        const pos = origEditor.getPosition();
        if (pos) updateLineDetails(pos.lineNumber, 'left');
        const lLines = origEditor.getModel()?.getLineCount() || 1;
        const rLines = modEditor.getModel()?.getLineCount() || 1;
        setTotalLineCount(Math.max(1, lLines, rLines));
      });

      origEditor.onDidChangeCursorPosition((e: any) => {
        setActiveFocusSide('left');
        updateLineDetails(e.position.lineNumber, 'left');
      });

      origEditor.onDidChangeCursorSelection((e: any) => {
        const sel = e.selection;
        if (sel && !sel.isEmpty() && sel.endLineNumber >= sel.startLineNumber) {
          const origModel = origEditor.getModel();
          const txt = origModel ? origModel.getValueInRange(sel) : '';
          const newSel = {
            side: 'left' as const,
            startLine: sel.startLineNumber,
            endLine: sel.endLineNumber,
            text: txt,
          };
          activeSelectionRef.current = newSel;
          setActiveSelection(newSel);
          updateGutterDecorations(canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks, newSel);
        } else {
          activeSelectionRef.current = null;
          setActiveSelection(null);
          updateGutterDecorations(canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks, null);
        }
      });

      // Gutter Glyph Arrow Clicks on Left (⇨) or diff gap
      origEditor.onMouseDown((e: any) => {
        setActiveFocusSide('left');

        // Check if click is in a diff alignment gap / view zone to place cursor cleanly
        const handledGap = handleDiffGapClick(origEditor, 'left', e, chunksRef.current);
        if (handledGap) return;
        clearGapTargetDecorations();

        const line = e.target?.position?.lineNumber;
        if (!line) return;

        // Trigger transfer when clicking the glyph margin arrow (type 2) or line decorations arrow (type 4) - NEVER on line numbers (type 3)
        const isGlyphArrowClick =
          (e.target?.type === 2 ||
            e.target?.type === 4 ||
            e.target?.element?.classList?.contains('diffx-glyph-copy-l2r') ||
            e.target?.element?.classList?.contains('diffx-line-copy-l2r') ||
            Boolean(e.target?.element?.closest?.('.diffx-glyph-copy-l2r')) ||
            Boolean(e.target?.element?.closest?.('.diffx-line-copy-l2r'))) &&
          e.target?.type !== 3;

        const directChunk = findChunkAtLine(chunksRef.current, line, 'left');
        const sel = activeSelectionRef.current || activeSelection;
        const isSelectionClick = Boolean(
          sel &&
          sel.side === 'left' &&
          line >= sel.startLine &&
          line <= sel.endLine
        );

        if (directChunk || isSelectionClick) {
          if (directChunk) setActiveDiffChunk(directChunk);
          if (isGlyphArrowClick) {
            e.event?.preventDefault?.();
            e.event?.stopPropagation?.();
            clearGapTargetDecorations();
            const targetSel = (isSelectionClick && sel && sel.startLine !== sel.endLine)
              ? sel
              : {
                  side: 'left' as const,
                  startLine: line,
                  endLine: line,
                  text: origEditor.getModel()?.getLineContent(line) || '',
                };

            const srcLine = targetSel.startLine;
            const srcText = origEditor.getModel()?.getLineContent(srcLine) || '';
            triggerShiftAnimation('left-to-right', srcLine, srcText);
            const outRange: ChunkCopyRange = { startLine: 0, endLine: 0 };

            const selChunk = findChunkAtLine(chunksRef.current, targetSel.startLine, 'left');
            const validChunk = selChunk || directChunk;

            executeSelectedLinesCopyL2R(
              origEditor.getModel(),
              modEditor.getModel(),
              targetSel,
              validChunk,
              outRange,
              modEditor,
              chunksRef.current,
              origEditor,
              diffEditorRef.current
            );

            rightContentRef.current = modEditor.getValue();
            setRightDirty(true);
            setLastModifiedSide('right');
            setActiveFocusSide('right');
            updateLineDetails(targetSel.startLine, 'left');
            flashCopiedHighlight('left', targetSel.startLine, targetSel.endLine, false);
            if (outRange.startLine > 0) {
              flashCopiedHighlight('right', outRange.startLine, outRange.endLine, false);
            }
            if (targetSel.startLine === targetSel.endLine) {
              onUpdateStatus(`Copied line ${targetSel.startLine} Left ⇨ Right`);
            } else {
              onUpdateStatus(`Copied selected lines ${targetSel.startLine}–${targetSel.endLine} Left ⇨ Right`);
            }
            setActiveSelection(null);
            activeSelectionRef.current = null;
            updateGutterDecorations(canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks, null);
          }
        }
      });

      // Gutter Glyph Arrow Clicks on Right (⇦) or diff gap
      modEditor.onMouseDown((e: any) => {
        setActiveFocusSide('right');

        // Check if click is in a diff alignment gap / view zone to place cursor cleanly
        const handledGap = handleDiffGapClick(modEditor, 'right', e, chunksRef.current);
        if (handledGap) return;
        clearGapTargetDecorations();

        const line = e.target?.position?.lineNumber;
        if (!line) return;

        // Trigger transfer when clicking the glyph margin arrow (type 2) or line decorations arrow (type 4) - NEVER on line numbers (type 3)
        const isGlyphArrowClick =
          (e.target?.type === 2 ||
            e.target?.type === 4 ||
            e.target?.element?.classList?.contains('diffx-glyph-copy-r2l') ||
            e.target?.element?.classList?.contains('diffx-line-copy-r2l') ||
            Boolean(e.target?.element?.closest?.('.diffx-glyph-copy-r2l')) ||
            Boolean(e.target?.element?.closest?.('.diffx-line-copy-r2l'))) &&
          e.target?.type !== 3;

        const directChunk = findChunkAtLine(chunksRef.current, line, 'right');
        const sel = activeSelectionRef.current || activeSelection;
        const isSelectionClick = Boolean(
          sel &&
          sel.side === 'right' &&
          line >= sel.startLine &&
          line <= sel.endLine
        );

        if (directChunk || isSelectionClick) {
          if (directChunk) setActiveDiffChunk(directChunk);
          if (isGlyphArrowClick) {
            e.event?.preventDefault?.();
            e.event?.stopPropagation?.();
            clearGapTargetDecorations();
            const targetSel = (isSelectionClick && sel && sel.startLine !== sel.endLine)
              ? sel
              : {
                  side: 'right' as const,
                  startLine: line,
                  endLine: line,
                  text: modEditor.getModel()?.getLineContent(line) || '',
                };

            const srcLine = targetSel.startLine;
            const srcText = modEditor.getModel()?.getLineContent(srcLine) || '';
            triggerShiftAnimation('right-to-left', srcLine, srcText);
            const outRange: ChunkCopyRange = { startLine: 0, endLine: 0 };

            const selChunk = findChunkAtLine(chunksRef.current, targetSel.startLine, 'right');
            const validChunk = selChunk || directChunk;

            executeSelectedLinesCopyR2L(
              origEditor.getModel(),
              modEditor.getModel(),
              targetSel,
              validChunk,
              outRange,
              origEditor,
              chunksRef.current,
              modEditor,
              diffEditorRef.current
            );

            leftContentRef.current = origEditor.getValue();
            setLeftDirty(true);
            setLastModifiedSide('left');
            setActiveFocusSide('left');
            updateLineDetails(targetSel.startLine, 'right');
            flashCopiedHighlight('right', targetSel.startLine, targetSel.endLine, false);
            if (outRange.startLine > 0) {
              flashCopiedHighlight('left', outRange.startLine, outRange.endLine, false);
            }
            if (targetSel.startLine === targetSel.endLine) {
              onUpdateStatus(`Copied line ${targetSel.startLine} Right ⇦ Left`);
            } else {
              onUpdateStatus(`Copied selected lines ${targetSel.startLine}–${targetSel.endLine} Right ⇦ Left`);
            }
            setActiveSelection(null);
            activeSelectionRef.current = null;
            updateGutterDecorations(canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks, null);
          }
        }
      });

      // Synchronize scroll with far-left overview map viewport indicator
      origEditor.onDidScrollChange(() => {
        const ranges = origEditor.getVisibleRanges();
        if (ranges && ranges.length > 0) {
          setVisibleStartLine(ranges[0].startLineNumber);
          setVisibleLineCount(Math.max(1, ranges[0].endLineNumber - ranges[0].startLineNumber + 1));
        }
      });
      modEditor.onDidScrollChange(() => {
        const ranges = modEditor.getVisibleRanges();
        if (ranges && ranges.length > 0) {
          setVisibleStartLine(ranges[0].startLineNumber);
          setVisibleLineCount(Math.max(1, ranges[0].endLineNumber - ranges[0].startLineNumber + 1));
        }
      });

      updateLineDetails(1, 'left');
      setTimeout(updateGutterDecorations, 100);
    } catch {
      // non-fatal
    }
  };

  const handleNextDiff = () => {
    const chunks = canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks;
    if (!chunks.length || !diffEditorRef.current) return;

    const editor = activeFocusSide === 'left'
      ? diffEditorRef.current.getOriginalEditor()
      : diffEditorRef.current.getModifiedEditor();
    const currentLine = editor.getPosition()?.lineNumber || 1;

    // Find first chunk strictly after current line
    const nextChunk = chunks.find((c) => {
      const line = activeFocusSide === 'left' ? (c.originalStart || c.modifiedStart) : (c.modifiedStart || c.originalStart);
      return line > currentLine;
    });

    if (nextChunk) {
      handleJumpToChunk(nextChunk);
    } else {
      // Wrap around to first chunk
      handleJumpToChunk(chunks[0]);
    }
  };

  const handlePrevDiff = () => {
    const chunks = canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks;
    if (!chunks.length || !diffEditorRef.current) return;

    const editor = activeFocusSide === 'left'
      ? diffEditorRef.current.getOriginalEditor()
      : diffEditorRef.current.getModifiedEditor();
    const currentLine = editor.getPosition()?.lineNumber || 1;

    // Find last chunk strictly before current line
    const reversed = [...chunks].reverse();
    const prevChunk = reversed.find((c) => {
      const line = activeFocusSide === 'left' ? (c.originalStart || c.modifiedStart) : (c.modifiedStart || c.originalStart);
      return line < currentLine;
    });

    if (prevChunk) {
      handleJumpToChunk(prevChunk);
    } else {
      // Wrap around to last chunk
      handleJumpToChunk(chunks[chunks.length - 1]);
    }
  };

  // Copy Left to Right (⇨)
  const handleCopyL2R = (targetChunk?: DiffChunk) => {
    if (!diffEditorRef.current) return;
    const origEditor = diffEditorRef.current.getOriginalEditor();
    const modEditor = diffEditorRef.current.getModifiedEditor();
    const origModel = origEditor.getModel();
    const modModel = modEditor.getModel();
    if (!origModel || !modModel) return;

    const outRange: ChunkCopyRange = { startLine: 0, endLine: 0 };
    const sel = activeSelectionRef.current || activeSelection;

    if (!targetChunk && sel && sel.side === 'left') {
      clearGapTargetDecorations();
      const srcText = origModel.getLineContent(sel.startLine);
      triggerShiftAnimation('left-to-right', sel.startLine, srcText);
      const selChunk = findChunkAtLine(chunksRef.current, sel.startLine, 'left');
      const isOverlapping = Boolean(
        selChunk &&
        selChunk.originalEnd > 0 &&
        selChunk.originalStart <= sel.endLine &&
        selChunk.originalEnd >= sel.startLine
      );
      const validChunk = isOverlapping ? selChunk : null;
      collapseEditorGapViewZones(
        modEditor,
        validChunk ? validChunk.modifiedStart : mapLineNumber(chunksRef.current, sel.startLine, 'left')
      );
      collapseEditorGapViewZones(origEditor, sel.startLine);
      executeSelectedLinesCopyL2R(origModel, modModel, sel, validChunk, outRange, modEditor, chunksRef.current, origEditor, diffEditorRef.current);
      const updated = modModel.getValue();
      rightContentRef.current = updated;
      setRightDirty(true);
      setLastModifiedSide('right');
      setActiveFocusSide('right');
      updateLineDetails(sel.startLine, 'left');
      flashCopiedHighlight('left', sel.startLine, sel.endLine, false);
      if (outRange.startLine > 0) {
        flashCopiedHighlight('right', outRange.startLine, outRange.endLine, false);
      }
      onUpdateStatus(`Copied selected lines ${sel.startLine}–${sel.endLine} Left ⇨ Right`);
      setActiveSelection(null);
      activeSelectionRef.current = null;
      updateGutterDecorations(canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks, null);
      return;
    }

    let chunk: DiffChunk | null | undefined = targetChunk;
    if (!chunk && activeGapRef.current?.side === 'left') {
      chunk = activeGapRef.current.chunk || findChunkAtGap(chunksRef.current, activeGapRef.current.afterLineNumber, 'left');
    }
    if (!chunk) {
      const activeLine = cursorLineNumber || origEditor.getPosition()?.lineNumber || 1;
      chunk = findChunkAtLine(chunksRef.current, activeLine, 'left');
    }

    if (chunk) {
      const srcLine = chunk.originalStart > 0 && chunk.originalEnd >= chunk.originalStart ? chunk.originalStart : 1;
      const srcText = chunk.originalStart > 0 && chunk.originalEnd >= chunk.originalStart ? origModel.getLineContent(srcLine) : '';
      triggerShiftAnimation('left-to-right', srcLine, srcText);

      collapseEditorGapViewZones(modEditor, chunk.modifiedStart);
      collapseEditorGapViewZones(origEditor, chunk.originalStart);
      clearGapTargetDecorations();
      executeChunkCopyL2R(origModel, modModel, chunk, outRange, modEditor, origEditor, diffEditorRef.current);
      const updated = modModel.getValue();
      rightContentRef.current = updated;
      setRightDirty(true);
      setLastModifiedSide('right');
      setActiveFocusSide('right');
      const targetLine = (chunk.originalStart > 0 && chunk.originalEnd >= chunk.originalStart) ? chunk.originalStart : (outRange.startLine || 1);
      updateLineDetails(targetLine, 'left');
      if (chunk.originalStart > 0 && chunk.originalEnd >= chunk.originalStart) {
        flashCopiedHighlight('left', chunk.originalStart, chunk.originalEnd, false);
      }
      if (outRange.startLine > 0) {
        flashCopiedHighlight('right', outRange.startLine, outRange.endLine, false);
      }
      const isGapDelete = chunk.originalEnd === 0 && chunk.modifiedStart > 0;
      onUpdateStatus(isGapDelete ? `Copied empty space Left ⇨ Right (deleted line(s) on Right)` : `Copied diff chunk Left ⇨ Right`);
    } else {
      handleCopyActiveLineL2R();
    }
  };

  // Copy Right to Left (⇦)
  const handleCopyR2L = (targetChunk?: DiffChunk) => {
    if (!diffEditorRef.current) return;
    const origEditor = diffEditorRef.current.getOriginalEditor();
    const modEditor = diffEditorRef.current.getModifiedEditor();
    const origModel = origEditor.getModel();
    const modModel = modEditor.getModel();
    if (!origModel || !modModel) return;

    const outRange: ChunkCopyRange = { startLine: 0, endLine: 0 };
    const sel = activeSelectionRef.current || activeSelection;

    if (!targetChunk && sel && sel.side === 'right') {
      clearGapTargetDecorations();
      const srcText = modModel.getLineContent(sel.startLine);
      triggerShiftAnimation('right-to-left', sel.startLine, srcText);
      const selChunk = findChunkAtLine(chunksRef.current, sel.startLine, 'right');
      const isOverlapping = Boolean(
        selChunk &&
        selChunk.modifiedEnd > 0 &&
        selChunk.modifiedStart <= sel.endLine &&
        selChunk.modifiedEnd >= sel.startLine
      );
      const validChunk = isOverlapping ? selChunk : null;
      collapseEditorGapViewZones(
        origEditor,
        validChunk ? validChunk.originalStart : mapLineNumber(chunksRef.current, sel.startLine, 'right')
      );
      collapseEditorGapViewZones(modEditor, sel.startLine);
      executeSelectedLinesCopyR2L(origModel, modModel, sel, validChunk, outRange, origEditor, chunksRef.current, modEditor, diffEditorRef.current);
      const updated = origModel.getValue();
      leftContentRef.current = updated;
      setLeftDirty(true);
      setLastModifiedSide('left');
      setActiveFocusSide('left');
      updateLineDetails(sel.startLine, 'right');
      flashCopiedHighlight('right', sel.startLine, sel.endLine, false);
      if (outRange.startLine > 0) {
        flashCopiedHighlight('left', outRange.startLine, outRange.endLine, false);
      }
      onUpdateStatus(`Copied selected lines ${sel.startLine}–${sel.endLine} Right ⇦ Left`);
      setActiveSelection(null);
      activeSelectionRef.current = null;
      updateGutterDecorations(canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks, null);
      return;
    }

    let chunk: DiffChunk | null | undefined = targetChunk;
    if (!chunk && activeGapRef.current?.side === 'right') {
      chunk = activeGapRef.current.chunk || findChunkAtGap(chunksRef.current, activeGapRef.current.afterLineNumber, 'right');
    }
    if (!chunk) {
      const activeLine = cursorLineNumber || modEditor.getPosition()?.lineNumber || 1;
      chunk = findChunkAtLine(chunksRef.current, activeLine, 'right');
    }

    if (chunk) {
      const srcLine = chunk.modifiedStart > 0 && chunk.modifiedEnd >= chunk.modifiedStart ? chunk.modifiedStart : 1;
      const srcText = chunk.modifiedStart > 0 && chunk.modifiedEnd >= chunk.modifiedStart ? modModel.getLineContent(srcLine) : '';
      triggerShiftAnimation('right-to-left', srcLine, srcText);

      collapseEditorGapViewZones(origEditor, chunk.originalStart);
      collapseEditorGapViewZones(modEditor, chunk.modifiedStart);
      clearGapTargetDecorations();
      executeChunkCopyR2L(origModel, modModel, chunk, outRange, origEditor, modEditor, diffEditorRef.current);
      const updated = origModel.getValue();
      leftContentRef.current = updated;
      setLeftDirty(true);
      setLastModifiedSide('left');
      setActiveFocusSide('left');
      const targetLine = (chunk.modifiedStart > 0 && chunk.modifiedEnd >= chunk.modifiedStart) ? chunk.modifiedStart : (outRange.startLine || 1);
      updateLineDetails(targetLine, 'right');
      if (chunk.modifiedStart > 0 && chunk.modifiedEnd >= chunk.modifiedStart) {
        flashCopiedHighlight('right', chunk.modifiedStart, chunk.modifiedEnd, false);
      }
      if (outRange.startLine > 0) {
        flashCopiedHighlight('left', outRange.startLine, outRange.endLine, false);
      }
      const isGapDelete = chunk.modifiedEnd === 0 && chunk.originalStart > 0;
      onUpdateStatus(isGapDelete ? `Copied empty space Right ⇦ Left (deleted line(s) on Left)` : `Copied diff chunk Right ⇦ Left`);
    } else {
      handleCopyActiveLineR2L();
    }
  };

  // Single active line copy L -> R (respects alignment gaps)
  const handleCopyActiveLineL2R = () => {
    if (!diffEditorRef.current) return;
    const modEditor = diffEditorRef.current.getModifiedEditor();
    const origEditor = diffEditorRef.current.getOriginalEditor();
    const modModel = modEditor.getModel();
    const origModel = origEditor.getModel();
    if (!modModel || !origModel) return;

    if (activeGapRef.current) {
      handleCopyL2R();
      return;
    }

    if (cursorLineNumber === null) return;

    const chunk = findChunkAtLine(chunksRef.current, cursorLineNumber, 'left');
    if (chunk) {
      clearGapTargetDecorations();
      const outRange: ChunkCopyRange = { startLine: 0, endLine: 0 };
      const srcText = origModel.getLineContent(chunk.originalStart || cursorLineNumber);
      triggerShiftAnimation('left-to-right', chunk.originalStart || cursorLineNumber, srcText);
      collapseEditorGapViewZones(modEditor, chunk.modifiedStart);
      collapseEditorGapViewZones(origEditor, chunk.originalStart);
      executeChunkCopyL2R(origModel, modModel, chunk, outRange, modEditor, origEditor, diffEditorRef.current);
      rightContentRef.current = modModel.getValue();
      setRightDirty(true);
      setLastModifiedSide('right');
      setActiveFocusSide('right');
      updateLineDetails(cursorLineNumber, 'left');
      flashCopiedHighlight('left', chunk.originalStart, chunk.originalEnd || chunk.originalStart, false);
      if (outRange.startLine > 0) {
        flashCopiedHighlight('right', outRange.startLine, outRange.endLine, false);
      }
      onUpdateStatus(`Copied diff chunk Left ⇨ Right`);
      return;
    }

    const leftLine = cursorLineNumber <= origModel.getLineCount() ? origModel.getLineContent(cursorLineNumber) : '';
    triggerShiftAnimation('left-to-right', cursorLineNumber, leftLine);
    const rightLineNum = mapLineNumber(chunksRef.current, cursorLineNumber, 'left');
    const clampedRightLineNum = Math.max(1, Math.min(rightLineNum, modModel.getLineCount()));
    collapseEditorGapViewZones(modEditor, clampedRightLineNum);
    collapseEditorGapViewZones(origEditor, cursorLineNumber);
    const range = {
      startLineNumber: clampedRightLineNum,
      startColumn: 1,
      endLineNumber: clampedRightLineNum,
      endColumn: modModel.getLineMaxColumn(clampedRightLineNum),
    };
    modModel.pushEditOperations([], [{ range, text: leftLine }], () => null);
    rightContentRef.current = modModel.getValue();
    setRightDirty(true);
    setLastModifiedSide('right');
    setActiveFocusSide('right');
    updateLineDetails(cursorLineNumber, 'left');
    flashCopiedHighlight('left', cursorLineNumber, cursorLineNumber, false);
    flashCopiedHighlight('right', clampedRightLineNum, clampedRightLineNum, false);
    onUpdateStatus(`Copied line ${cursorLineNumber} Left ⇨ Right`);
  };

  // Single active line copy R -> L (respects alignment gaps)
  const handleCopyActiveLineR2L = () => {
    if (!diffEditorRef.current) return;
    const modEditor = diffEditorRef.current.getModifiedEditor();
    const origEditor = diffEditorRef.current.getOriginalEditor();
    const modModel = modEditor.getModel();
    const origModel = origEditor.getModel();
    if (!modModel || !origModel) return;

    if (activeGapRef.current) {
      handleCopyR2L();
      return;
    }

    if (cursorLineNumber === null) return;

    const chunk = findChunkAtLine(chunksRef.current, cursorLineNumber, 'right');
    if (chunk) {
      clearGapTargetDecorations();
      const outRange: ChunkCopyRange = { startLine: 0, endLine: 0 };
      const srcText = modModel.getLineContent(chunk.modifiedStart || cursorLineNumber);
      triggerShiftAnimation('right-to-left', chunk.modifiedStart || cursorLineNumber, srcText);
      collapseEditorGapViewZones(origEditor, chunk.originalStart);
      collapseEditorGapViewZones(modEditor, chunk.modifiedStart);
      executeChunkCopyR2L(origModel, modModel, chunk, outRange, origEditor, modEditor, diffEditorRef.current);
      leftContentRef.current = origModel.getValue();
      setLeftDirty(true);
      setLastModifiedSide('left');
      setActiveFocusSide('left');
      updateLineDetails(cursorLineNumber, 'right');
      flashCopiedHighlight('right', chunk.modifiedStart, chunk.modifiedEnd || chunk.modifiedStart, false);
      if (outRange.startLine > 0) {
        flashCopiedHighlight('left', outRange.startLine, outRange.endLine, false);
      }
      onUpdateStatus(`Copied diff chunk Right ⇦ Left`);
      return;
    }

    const rightLine = cursorLineNumber <= modModel.getLineCount() ? modModel.getLineContent(cursorLineNumber) : '';
    triggerShiftAnimation('right-to-left', cursorLineNumber, rightLine);
    const leftLineNum = mapLineNumber(chunksRef.current, cursorLineNumber, 'right');
    const clampedLeftLineNum = Math.max(1, Math.min(leftLineNum, origModel.getLineCount()));
    collapseEditorGapViewZones(origEditor, clampedLeftLineNum);
    collapseEditorGapViewZones(modEditor, cursorLineNumber);
    const range = {
      startLineNumber: clampedLeftLineNum,
      startColumn: 1,
      endLineNumber: clampedLeftLineNum,
      endColumn: origModel.getLineMaxColumn(clampedLeftLineNum),
    };
    origModel.pushEditOperations([], [{ range, text: rightLine }], () => null);
    leftContentRef.current = origModel.getValue();
    setLeftDirty(true);
    setLastModifiedSide('left');
    setActiveFocusSide('left');
    updateLineDetails(cursorLineNumber, 'right');
    flashCopiedHighlight('right', cursorLineNumber, cursorLineNumber, false);
    flashCopiedHighlight('left', clampedLeftLineNum, clampedLeftLineNum, false);
    onUpdateStatus(`Copied line ${cursorLineNumber} Right ⇦ Left`);
  };

  // Safe Save Operations (Direct save without modal popups - Beyond Compare style)
  const handleSaveLeft = async () => {
    if (!leftPath) return;
    setLoadError(null);
    const content = diffEditorRef.current?.getOriginalEditor()?.getValue() ?? leftContentRef.current;
    if (window.diffxAPI) {
      try {
        const res = await window.diffxAPI.saveFile({
          filePath: leftPath,
          content,
          createBackup: false,
        });
        if (res.success) {
          setLeftDirty(false);
          leftContentRef.current = content;
          rawLeftContentRef.current = content;
          if (leftData) {
            setLeftData({ ...leftData, content });
          }
          onUpdateStatus(`Saved left file: ${leftPath.split(/[/\\]/).pop()}`);
        } else {
          setLoadError(`Save failed: ${res.error}`);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setLoadError(`Save failed: ${msg}`);
      }
    }
  };

  const handleSaveRight = async () => {
    if (!rightPath) return;
    setLoadError(null);
    const content = diffEditorRef.current?.getModifiedEditor()?.getValue() ?? rightContentRef.current;
    if (window.diffxAPI) {
      try {
        const res = await window.diffxAPI.saveFile({
          filePath: rightPath,
          content,
          createBackup: false,
        });
        if (res.success) {
          setRightDirty(false);
          rightContentRef.current = content;
          rawRightContentRef.current = content;
          if (rightData) {
            setRightData({ ...rightData, content });
          }
          onUpdateStatus(`Saved right file: ${rightPath.split(/[/\\]/).pop()}`);
        } else {
          setLoadError(`Save failed: ${res.error}`);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setLoadError(`Save failed: ${msg}`);
      }
    }
  };

  const handleRevertAll = () => {
    if (leftData) {
      leftContentRef.current = leftData.content;
      if (diffEditorRef.current) {
        diffEditorRef.current.getOriginalEditor().setValue(leftData.content);
      }
      setLeftDirty(false);
    }
    if (rightData) {
      rightContentRef.current = rightData.content;
      if (diffEditorRef.current) {
        diffEditorRef.current.getModifiedEditor().setValue(rightData.content);
      }
      setRightDirty(false);
    }
  };

  // Keyboard Shortcuts:
  // Native Monaco handles Ctrl+Z, Ctrl+Y, Ctrl+C, Ctrl+V when text is focused.
  // We provide Alt+Right (L2R), Alt+Left (R2L), Alt+Down (Next Diff), Alt+Up (Prev Diff), Ctrl+S (Save), Ctrl+F (Find).
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCtrlOrCmd = e.ctrlKey || e.metaKey;

      // Check if one of the editors has active text focus
      const origEditor = diffEditorRef.current?.getOriginalEditor();
      const modEditor = diffEditorRef.current?.getModifiedEditor();
      const hasEditorFocus = origEditor?.hasTextFocus() || modEditor?.hasTextFocus();

      // Diff Navigation Shortcuts: Alt+Down / Alt+Up (or Ctrl+Down / Ctrl+Up outside editor)
      if ((e.altKey && e.key === 'ArrowDown') || (!hasEditorFocus && isCtrlOrCmd && e.key === 'ArrowDown')) {
        e.preventDefault();
        handleNextDiff();
        return;
      }
      if ((e.altKey && e.key === 'ArrowUp') || (!hasEditorFocus && isCtrlOrCmd && e.key === 'ArrowUp')) {
        e.preventDefault();
        handlePrevDiff();
        return;
      }

      // Refresh / Compare: F5 or Ctrl+R
      if (e.key === 'F5' || (isCtrlOrCmd && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'r')) {
        e.preventDefault();
        loadFiles();
        return;
      }

      // Beyond Compare Transfer Shortcuts: Alt+Right (L2R), Alt+Left (R2L)
      if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        handleCopyL2R();
        return;
      }
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        handleCopyR2L();
        return;
      }

      // Find: Ctrl+F / Cmd+F (let Monaco handle natively when editor already has focus to prevent double-trigger)
      if (isCtrlOrCmd && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        if (!diffEditorRef.current) return;
        if (hasEditorFocus) return;
        e.preventDefault();
        const targetEditor = activeFocusSide === 'left' ? origEditor : modEditor;
        targetEditor?.focus();
        targetEditor?.getAction('actions.find')?.run();
        return;
      }

      // Save: Ctrl+S / Cmd+S (Direct save without popup)
      if (isCtrlOrCmd && e.key.toLowerCase() === 's') {
        if (!diffEditorRef.current) return;
        e.preventDefault();
        const targetSide = origEditor?.hasTextFocus()
          ? 'left'
          : modEditor?.hasTextFocus()
          ? 'right'
          : rightDirty && !leftDirty
          ? 'right'
          : leftDirty && !rightDirty
          ? 'left'
          : activeFocusSide || lastModifiedSide || 'right';
        if (targetSide === 'left') {
          handleSaveLeft();
        } else {
          handleSaveRight();
        }
        return;
      }

      // When cursor is placed in an alignment gap (empty space): handle typing, Enter, paste, escape
      if (activeGapRef.current) {
        const gap = activeGapRef.current;
        const gapEditor = gap.side === 'left' ? origEditor : modEditor;
        if (isCtrlOrCmd && e.key.toLowerCase() === 'v') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          navigator.clipboard.readText().then((clipText) => {
            if (clipText && gapEditor) insertIntoActiveGap(gapEditor, gap.side, clipText);
          }).catch(() => {});
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          if (gapEditor) insertIntoActiveGap(gapEditor, gap.side, '\n');
          return;
        }
        if (!isCtrlOrCmd && !e.altKey && e.key.length === 1) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          if (gapEditor) insertIntoActiveGap(gapEditor, gap.side, e.key);
          return;
        }
        if (e.key === 'Escape') {
          clearGapTargetDecorations();
          return;
        }
      }

      // Global Unified Undo: Ctrl+Z / Cmd+Z across both editors and entire web app
      if (isCtrlOrCmd && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const lastAction = globalHistoryRef.current.pop();
        const targetSide = lastAction ? lastAction.side : (activeFocusSide || lastModifiedSide || 'left');
        if (lastAction) {
          globalRedoRef.current.push(lastAction);
        }
        const targetEditor = targetSide === 'left' ? origEditor : modEditor;
        targetEditor?.focus();
        targetEditor?.trigger('diffx-global-undo', 'undo', null);
        onUpdateStatus(`Undid last change on ${targetSide === 'left' ? 'Left' : 'Right'}`);
        return;
      }

      // Global Unified Redo: Ctrl+Y / Cmd+Shift+Z across both editors and entire web app
      if (
        (isCtrlOrCmd && e.key.toLowerCase() === 'y') ||
        (isCtrlOrCmd && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const nextAction = globalRedoRef.current.pop();
        const targetSide = nextAction ? nextAction.side : (activeFocusSide || lastModifiedSide || 'left');
        if (nextAction) {
          globalHistoryRef.current.push(nextAction);
        }
        const targetEditor = targetSide === 'left' ? origEditor : modEditor;
        targetEditor?.focus();
        targetEditor?.trigger('diffx-global-redo', 'redo', null);
        onUpdateStatus(`Redid change on ${targetSide === 'left' ? 'Left' : 'Right'}`);
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [activeFocusSide, lastModifiedSide, handleSaveLeft, handleSaveRight, handleCopyL2R, handleCopyR2L]);

  // Listen to global mdiff menu/shortcut commands
  useEffect(() => {
    const onRefresh = () => loadFiles();
    const onNextDiff = () => handleNextDiff();
    const onPrevDiff = () => handlePrevDiff();
    const onCopyL2R = () => handleCopyL2R();
    const onCopyR2L = () => handleCopyR2L();
    const onSwap = () => handleSwap();

    window.addEventListener('mdiff:refresh', onRefresh);
    window.addEventListener('mdiff:next-diff', onNextDiff);
    window.addEventListener('mdiff:prev-diff', onPrevDiff);
    window.addEventListener('mdiff:copy-l2r', onCopyL2R);
    window.addEventListener('mdiff:copy-r2l', onCopyR2L);
    window.addEventListener('mdiff:swap-sides', onSwap);
    return () => {
      window.removeEventListener('mdiff:refresh', onRefresh);
      window.removeEventListener('mdiff:next-diff', onNextDiff);
      window.removeEventListener('mdiff:prev-diff', onPrevDiff);
      window.removeEventListener('mdiff:copy-l2r', onCopyL2R);
      window.removeEventListener('mdiff:copy-r2l', onCopyR2L);
      window.removeEventListener('mdiff:swap-sides', onSwap);
    };
  }, [leftPath, rightPath, handleCopyL2R, handleCopyR2L]);

  const editorLanguage = format === 'xml' ? 'xml' : format === 'json' ? 'json' : 'yaml';
  const leftMeta = formatFileMetadata(leftData, leftPath, format);
  const rightMeta = formatFileMetadata(rightData, rightPath, format);

  return (
    <div className="flex-1 flex flex-col h-full bg-white dark:bg-black overflow-hidden text-neutral-900 dark:text-neutral-100 font-sans select-none w-full max-w-full">
      {/* ================= 1. Beyond Compare Action Toolbar ================= */}
      <div className="bg-[#f0f0f0] dark:bg-[#0a0a0a] border-b border-[#c8c8c8] dark:border-neutral-800 px-2 py-1 flex items-center justify-between text-xs flex-shrink-0 select-none shadow-xs">
        {/* Left Toolbar Items */}
        <div className="flex items-center space-x-1.5">
          {onNavigateHome && (
            <button
              onClick={onNavigateHome}
              title="Return to Sessions Home"
              className="p-1 rounded bg-white dark:bg-neutral-900 hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-300 dark:border-neutral-800 transition shadow-xs"
            >
              <Home className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Jumpers */}
          <button
            onClick={handlePrevDiff}
            data-action="prev-diff"
            title="Previous Difference (Alt+Up)"
            className="flex items-center space-x-1 px-2.5 py-1 rounded bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 text-[11px] shadow-xs"
          >
            <ArrowUp className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
            <span>Prev</span>
          </button>
          <button
            onClick={handleNextDiff}
            data-action="next-diff"
            title="Next Difference (Alt+Down)"
            className="flex items-center space-x-1 px-2.5 py-1 rounded bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 text-[11px] shadow-xs"
          >
            <ArrowDown className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
            <span>Next</span>
          </button>

          <span className="h-4 w-px bg-neutral-300 dark:bg-neutral-800 mx-0.5" />

          {/* Beyond Compare View Filter Trio */}
          <div className="flex items-center bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded p-0.5 shadow-xs">
            <button
              onClick={() => setActiveFilter('all')}
              data-action="filter-all"
              title="Show All (*)"
              className={`px-2.5 py-0.5 rounded text-[11px] font-medium transition ${
                activeFilter === 'all'
                  ? 'bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950 font-semibold shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              * All
            </button>
            <button
              onClick={() => setActiveFilter('diffs')}
              data-action="filter-diffs"
              title="Show Differences Only (≠)"
              className={`px-2.5 py-0.5 rounded text-[11px] font-medium transition ${
                activeFilter === 'diffs'
                  ? 'bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950 font-semibold shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              ≠ Diffs
            </button>
            <button
              onClick={() => setActiveFilter('same')}
              data-action="filter-same"
              title="Show Same Only (=)"
              className={`px-2.5 py-0.5 rounded text-[11px] font-medium transition ${
                activeFilter === 'same'
                  ? 'bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950 font-semibold shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              = Same
            </button>
          </div>

          <span className="h-4 w-px bg-neutral-300 dark:bg-neutral-800 mx-0.5" />

          {/* Intelligent Auto-Structure Checkbox */}
          <label
            className="flex items-center space-x-1.5 px-2 py-0.5 rounded bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-[11px] font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer shadow-xs select-none hover:bg-neutral-50 dark:hover:bg-neutral-800"
            title="Intelligently detect language and auto-structure XML, JSON, YAML, HTML, and SQL with embedded content to eliminate false differences"
          >
            <input
              type="checkbox"
              checked={preFormatStructure}
              onChange={(e) => handleTogglePreFormat(e.target.checked)}
              className="rounded border-neutral-400 text-blue-600 focus:ring-0 cursor-pointer w-3.5 h-3.5"
            />
            <span className="font-semibold text-neutral-800 dark:text-neutral-200">Auto-Structure / Pretty Print</span>
          </label>

          {/* Beyond Compare style Ignore Whitespace toggle */}
          <label
            className="flex items-center space-x-1.5 px-2 py-0.5 rounded bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-[11px] font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer shadow-xs select-none hover:bg-neutral-50 dark:hover:bg-neutral-800"
            title="Ignore leading/trailing whitespace differences (Beyond Compare default)"
          >
            <input
              type="checkbox"
              checked={ignoreWhitespace}
              onChange={(e) => setIgnoreWhitespace(e.target.checked)}
              className="rounded border-neutral-400 text-blue-600 focus:ring-0 cursor-pointer w-3.5 h-3.5"
            />
            <span className="text-neutral-800 dark:text-neutral-200">Ignore Whitespace</span>
          </label>

          {(leftPath || rightPath) && (
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                diffChunks.length > 0
                  ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
                  : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
              }`}
              title="Total difference sections detected"
            >
              {diffChunks.length} diff section{diffChunks.length === 1 ? '' : 's'}
            </span>
          )}

          {detectedFormatBadge && preFormatStructure && (
            <span
              className="flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
              title={`Intelligently structured as ${detectedFormatBadge}`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
              <span>{detectedFormatBadge}</span>
            </span>
          )}
        </div>

        {/* Right side actions */}
        <div className="flex items-center space-x-1.5 flex-shrink-0">
          {/* Revert Edits */}
          {(leftDirty || rightDirty) && (
            <button
              onClick={handleRevertAll}
              title="Revert unsaved edits"
              className="flex items-center space-x-1 px-2 py-0.5 rounded bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 text-[11px] shadow-xs"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Revert</span>
            </button>
          )}
        </div>
      </div>

      {/* ================= 2. Beyond Compare Dual Address Header (Strict 50/50 Split) ================= */}
      <div className="bg-[#f6f6f6] dark:bg-[#0c0c0c] border-b border-[#d0d0d0] dark:border-neutral-800 p-1 flex items-center space-x-1.5 flex-shrink-0 w-full max-w-full overflow-hidden">
        {/* Left Address Box (supports drag & drop) */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDraggingLeft(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDraggingLeft(false);
          }}
          onDrop={handleDropLeft}
          className={`flex-1 min-w-0 flex items-center bg-white dark:bg-black border ${
            isDraggingLeft
              ? 'border-blue-500 ring-2 ring-blue-500/50 bg-blue-50/20'
              : 'border-blue-400 dark:border-blue-900/70'
          } rounded px-1.5 py-0.5 shadow-xs focus-within:ring-1 focus-within:ring-blue-500 transition`}
          title={leftPath || 'Left file (drop file here)'}
        >
          <span className="w-4 h-4 rounded bg-blue-600 text-white font-bold text-[10px] flex items-center justify-center flex-shrink-0 shadow-xs mr-1.5">
            L
          </span>
          <FileCode className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 mr-1.5 flex-shrink-0" />
          <input
            type="text"
            value={leftPath}
            onChange={(e) => onSetLeftPath(e.target.value)}
            placeholder="Left config/XML path (or drag & drop file here)..."
            className="bg-transparent text-[11px] w-full min-w-0 focus:outline-none font-mono text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 truncate"
            title={leftPath || 'Left file path'}
          />
          {leftDirty && (
            <button
              onClick={handleSaveLeft}
              title="Save Left File Changes (Ctrl+S)"
              className="ml-1 px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold text-[10px] flex items-center space-x-1 shadow-xs transition flex-shrink-0 animate-pulse"
            >
              <Save className="w-3 h-3" />
              <span>Save</span>
            </button>
          )}
          <button
            onClick={handlePickLeft}
            title="Browse Left File (Yellow Folder)"
            className="ml-1 p-1 rounded bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700 transition flex-shrink-0 flex items-center space-x-1 shadow-xs"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
            <span className="text-[10px] font-semibold pr-0.5">Browse</span>
          </button>
        </div>

        {/* Swap Button */}
        <button
          onClick={handleSwap}
          data-action="swap"
          title="Swap Left and Right Files"
          className="p-1 rounded bg-[#eaeaea] dark:bg-neutral-900 hover:bg-neutral-300 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-300 dark:border-neutral-800 transition flex-shrink-0 shadow-xs"
        >
          <ArrowLeftRight className="w-3.5 h-3.5" />
        </button>

        {/* Right Address Box (supports drag & drop) */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDraggingRight(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDraggingRight(false);
          }}
          onDrop={handleDropRight}
          className={`flex-1 min-w-0 flex items-center bg-white dark:bg-black border ${
            isDraggingRight
              ? 'border-purple-500 ring-2 ring-purple-500/50 bg-purple-50/20'
              : 'border-purple-400 dark:border-purple-900/70'
          } rounded px-1.5 py-0.5 shadow-xs focus-within:ring-1 focus-within:ring-purple-500 transition`}
          title={rightPath || 'Right file (drop file here)'}
        >
          <span className="w-4 h-4 rounded bg-purple-600 text-white font-bold text-[10px] flex items-center justify-center flex-shrink-0 shadow-xs mr-1.5">
            R
          </span>
          <FileCode className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 mr-1.5 flex-shrink-0" />
          <input
            type="text"
            value={rightPath}
            onChange={(e) => onSetRightPath(e.target.value)}
            placeholder="Right config/XML path (or drag & drop file here)..."
            className="bg-transparent text-[11px] w-full min-w-0 focus:outline-none font-mono text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 truncate"
            title={rightPath || 'Right file path'}
          />
          {rightDirty && (
            <button
              onClick={handleSaveRight}
              title="Save Right File Changes (Ctrl+S)"
              className="ml-1 px-2 py-0.5 rounded bg-purple-600 hover:bg-purple-500 text-white font-semibold text-[10px] flex items-center space-x-1 shadow-xs transition flex-shrink-0 animate-pulse"
            >
              <Save className="w-3 h-3" />
              <span>Save</span>
            </button>
          )}
          <button
            onClick={handlePickRight}
            title="Browse Right File (Yellow Folder)"
            className="ml-1 p-1 rounded bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700 transition flex-shrink-0 flex items-center space-x-1 shadow-xs"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
            <span className="text-[10px] font-semibold pr-0.5">Browse</span>
          </button>
        </div>

        {/* Refresh Button */}
        <button
          onClick={loadFiles}
          data-action="reload"
          disabled={isLoading}
          title="Reload comparison (Ctrl+R)"
          className="p-1 rounded bg-[#eaeaea] dark:bg-neutral-900 hover:bg-neutral-300 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-300 dark:border-neutral-800 transition flex-shrink-0 shadow-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* ================= 3. Beyond Compare Dedicated Metadata Line (Image 3) ================= */}
      {(leftPath || rightPath) && (
        <div className="flex items-center bg-[#eaeaea] dark:bg-[#111111] border-b border-[#d8d8d8] dark:border-neutral-800 text-[10px] font-mono px-3 py-0.5 flex-shrink-0 select-none w-full max-w-full overflow-hidden text-neutral-600 dark:text-neutral-400">
          <div className="w-1/2 flex items-center space-x-2 truncate pr-2">
            {leftPath ? (
              <span className="flex items-center space-x-1 truncate text-blue-700 dark:text-blue-300 font-semibold" title={leftPath}>
                <FileCode className="w-3 h-3 text-blue-500 flex-shrink-0" />
                <span className="truncate">{leftPath}</span>
              </span>
            ) : (
              <span className="italic text-neutral-400">No config file on Left</span>
            )}
            {leftMeta && (
              <>
                <span className="text-neutral-400">•</span>
                <span className="flex items-center space-x-1 text-neutral-700 dark:text-neutral-300 font-medium flex-shrink-0">
                  <Database className="w-3 h-3 text-neutral-400 flex-shrink-0" />
                  <span>{leftMeta.formattedBytes}</span>
                </span>
                <span className="text-[9px] uppercase tracking-wider text-blue-600 dark:text-blue-400 flex-shrink-0">
                  {leftMeta.spec}
                </span>
              </>
            )}
          </div>

          <div className="h-3 w-px bg-neutral-300 dark:bg-neutral-800 mx-1 flex-shrink-0" />

          <div className="w-1/2 flex items-center space-x-2 truncate pl-2">
            {rightPath ? (
              <span className="flex items-center space-x-1 truncate text-purple-700 dark:text-purple-300 font-semibold" title={rightPath}>
                <FileCode className="w-3 h-3 text-purple-500 flex-shrink-0" />
                <span className="truncate">{rightPath}</span>
              </span>
            ) : (
              <span className="italic text-neutral-400">No config file on Right</span>
            )}
            {rightMeta && (
              <>
                <span className="text-neutral-400">•</span>
                <span className="flex items-center space-x-1 text-neutral-700 dark:text-neutral-300 font-medium flex-shrink-0">
                  <Database className="w-3 h-3 text-neutral-400 flex-shrink-0" />
                  <span>{rightMeta.formattedBytes}</span>
                </span>
                <span className="text-[9px] uppercase tracking-wider text-purple-600 dark:text-purple-400 flex-shrink-0">
                  {rightMeta.spec}
                </span>
              </>
            )}
          </div>
        </div>
      )}




      {/* Error / Warning Banner */}
      {loadError && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 px-3 py-1 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" />
            <span>{loadError}</span>
          </div>
          <button onClick={() => setLoadError(null)} className="font-bold text-[10px] uppercase">
            Dismiss
          </button>
        </div>
      )}

      {/* ================= 5. Monaco Diff Editor Canvas with Far-Left Overview Map ================= */}
      <div className="flex-1 flex flex-row min-h-0 bg-white dark:bg-black w-full overflow-hidden">
        {(leftPath || rightPath) && (
          <DiffOverviewMap
            chunks={canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks}
            totalLines={totalLineCount}
            currentLine={cursorLineNumber || 1}
            visibleStartLine={visibleStartLine}
            visibleLineCount={visibleLineCount}
            onScrollToChunk={handleJumpToChunk}
            onScrollToLine={(line) => {
              if (diffEditorRef.current) {
                try {
                  const orig = diffEditorRef.current.getOriginalEditor();
                  const mod = diffEditorRef.current.getModifiedEditor();
                  orig.revealLineInCenter(line);
                  const currentChunks = canonicalChunksRef.current.length ? canonicalChunksRef.current : diffChunks;
                  const mappedRight = mapLineNumber(currentChunks, line, 'left');
                  mod.revealLineInCenter(mappedRight > 0 ? mappedRight : line);
                  orig.setPosition({ lineNumber: line, column: 1 });
                  updateLineDetails(line, 'left');
                } catch {
                  // non-fatal
                }
              }
            }}
            theme={theme}
          />
        )}

        <div
          onDragEnter={handleContainerDragEnter}
          onDragOverCapture={handleContainerDragOver}
          onDragOver={handleContainerDragOver}
          onDragLeave={handleContainerDragLeave}
          onDropCapture={handleContainerDrop}
          onDrop={handleContainerDrop}
          className="flex-1 relative h-full min-w-0 overflow-hidden"
        >
          {/* Side-by-side empty state drop targets when no files are loaded */}
          {!leftPath && !rightPath ? (
            <div className="absolute inset-0 flex items-stretch select-none bg-white dark:bg-black">
              {/* Left Drop / Paste Target Zone */}
              <div
                tabIndex={0}
                onPaste={(e) => {
                  const txt = e.clipboardData?.getData('text/plain');
                  if (txt !== undefined) {
                    e.preventDefault();
                    handlePasteOrEditSide('left', 'paste', txt);
                  }
                }}
                onKeyDown={(e) => {
                  if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
                    e.preventDefault();
                    handlePasteOrEditSide('left', 'blank', e.key);
                  }
                }}
                onClick={(e) => e.currentTarget.focus()}
                className={`flex-1 flex flex-col items-center justify-center p-8 text-center cursor-text transition outline-none ${
                  dragHoverSide === 'left'
                    ? 'bg-blue-500/10 ring-2 ring-blue-500'
                    : 'hover:bg-neutral-50 dark:hover:bg-neutral-950 focus:bg-blue-50/40 dark:focus:bg-blue-950/20'
                }`}
              >
                <Boxes className="w-10 h-10 mb-2 stroke-[1.2] text-blue-500" />
                <h4 className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 mb-1">
                  Left Config / Pasted Text
                </h4>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mb-3 max-w-[260px]">
                  Drag &amp; drop XML/JSON/YAML, press <kbd className="px-1 py-0.5 bg-neutral-200 dark:bg-neutral-800 rounded text-[10px]">Ctrl+V</kbd> to paste, or browse
                </p>
                <div className="flex items-center space-x-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePickLeft();
                    }}
                    className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium shadow-xs transition cursor-pointer"
                  >
                    Browse Left File
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePasteOrEditSide('left', 'paste');
                    }}
                    className="px-2.5 py-1 rounded bg-white dark:bg-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700 text-[11px] font-medium shadow-xs transition cursor-pointer"
                  >
                    Paste / Type Text
                  </button>
                </div>
              </div>

              {/* Bare Minimum Light Divider Line */}
              <div className="w-px bg-[#e5e5e5] dark:bg-neutral-800 flex-shrink-0" />

              {/* Right Drop / Paste Target Zone */}
              <div
                tabIndex={0}
                onPaste={(e) => {
                  const txt = e.clipboardData?.getData('text/plain');
                  if (txt !== undefined) {
                    e.preventDefault();
                    handlePasteOrEditSide('right', 'paste', txt);
                  }
                }}
                onKeyDown={(e) => {
                  if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
                    e.preventDefault();
                    handlePasteOrEditSide('right', 'blank', e.key);
                  }
                }}
                onClick={(e) => e.currentTarget.focus()}
                className={`flex-1 flex flex-col items-center justify-center p-8 text-center cursor-text transition outline-none ${
                  dragHoverSide === 'right'
                    ? 'bg-purple-500/10 ring-2 ring-purple-500'
                    : 'hover:bg-neutral-50 dark:hover:bg-neutral-950 focus:bg-purple-50/40 dark:focus:bg-purple-950/20'
                }`}
              >
                <Boxes className="w-10 h-10 mb-2 stroke-[1.2] text-purple-500" />
                <h4 className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 mb-1">
                  Right Config / Pasted Text
                </h4>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mb-3 max-w-[260px]">
                  Drag &amp; drop XML/JSON/YAML, press <kbd className="px-1 py-0.5 bg-neutral-200 dark:bg-neutral-800 rounded text-[10px]">Ctrl+V</kbd> to paste, or browse
                </p>
                <div className="flex items-center space-x-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePickRight();
                    }}
                    className="px-2.5 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-medium shadow-xs transition cursor-pointer"
                  >
                    Browse Right File
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePasteOrEditSide('right', 'paste');
                    }}
                    className="px-2.5 py-1 rounded bg-white dark:bg-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700 text-[11px] font-medium shadow-xs transition cursor-pointer"
                  >
                    Paste / Type Text
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <DiffEditor
              height="100%"
              language={editorLanguage}
              original={leftInitialContent}
              modified={rightInitialContent}
              theme={theme === 'dark' ? 'beyond-compare-dark' : 'beyond-compare-light'}
              beforeMount={registerBeyondCompareThemes}
              onMount={handleEditorDidMount}
              options={{
                renderSideBySide,
                readOnly: false,
                originalEditable: true,
                fontSize: BEYOND_COMPARE_FONT_SIZE,
                lineHeight: BEYOND_COMPARE_LINE_HEIGHT,
                fontWeight: BEYOND_COMPARE_FONT_WEIGHT,
                fontFamily: BEYOND_COMPARE_FONT_FAMILY,
                mouseWheelZoom: true,
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                automaticLayout: true,
                diffCodeLens: false,
                renderIndicators: false,
                renderMarginRevertIcon: false,
                renderGutterMenu: false,
                renderOverviewRuler: false,
                diffWordWrap: 'off',
                smoothScrolling: false,
                cursorSmoothCaretAnimation: 'off',
                cursorBlinking: 'blink',
                glyphMargin: false,
                lineDecorationsWidth: 20,
                folding: false,
                lineNumbers: 'off',
                selectionHighlight: false,
                occurrencesHighlight: 'off',
                matchBrackets: 'never',
                renderValidationDecorations: 'off',
                stickyScroll: { enabled: false },
                maxComputationTime: 3000, // Bounded 3s advanced diff computation for fast + accurate alignment on large XML/config files
                diffAlgorithm: 'advanced',
                experimental: { showMoves: false },
                ignoreTrimWhitespace: ignoreWhitespace,
                hideUnchangedRegions: { enabled: false },
              } as any}
            />
          )}

          {/* Active Drag-and-Drop Overlay over loaded comparison */}
          {dragHoverSide && (leftPath || rightPath) && (
            <div className="absolute inset-0 z-40 flex pointer-events-none bg-black/40 backdrop-blur-[1px]">
              {/* Left Pane Highlight */}
              <div
                className={`flex-1 flex flex-col items-center justify-center transition border-r border-neutral-700 ${
                  dragHoverSide === 'left'
                    ? 'bg-blue-600/30 ring-4 ring-inset ring-blue-500'
                    : 'bg-black/30 opacity-40'
                }`}
              >
                <Boxes className="w-12 h-12 mb-2 text-blue-400 animate-bounce" />
                <span className="font-bold text-sm text-white drop-shadow-md">
                  Drop to Open as Left Config
                </span>
                <span className="text-xs text-blue-200 mt-1">
                  Replaces current Left pane
                </span>
              </div>

              {/* Right Pane Highlight */}
              <div
                className={`flex-1 flex flex-col items-center justify-center transition ${
                  dragHoverSide === 'right'
                    ? 'bg-purple-600/30 ring-4 ring-inset ring-purple-500'
                    : 'bg-black/30 opacity-40'
                }`}
              >
                <Boxes className="w-12 h-12 mb-2 text-purple-400 animate-bounce" />
                <span className="font-bold text-sm text-white drop-shadow-md">
                  Drop to Open as Right Config
                </span>
                <span className="text-xs text-purple-200 mt-1">
                  Replaces current Right pane
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ================= 6. Beyond Compare Line Details Split Inspection Bar (Image 3) ================= */}
      {(leftPath || rightPath) && (
        <LineDetailInspector
          leftLineNumber={inspectionLeftLine}
          rightLineNumber={inspectionRightLine}
          leftText={activeLeftLineText}
          rightText={activeRightLineText}
          onCopyLeftToRight={handleCopyActiveLineL2R}
          onCopyRightToLeft={handleCopyActiveLineR2L}
          theme={theme}
        />
      )}

      {/* Collapsible Semantic Inspector Drawer */}
      {showInspector && diffResult && (
        <div className="h-48 border-t border-neutral-300 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 flex flex-col flex-shrink-0">
          <div className="flex items-center justify-between px-3 py-1 bg-neutral-200 dark:bg-neutral-900 border-b border-neutral-300 dark:border-neutral-800 text-xs font-medium">
            <span>Semantic Property Inspector ({diffResult.items.length} changes)</span>
            <button
              onClick={() => setShowInspector(false)}
              className="text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-auto p-2">
            {diffResult.items.length === 0 ? (
              <div className="text-xs text-neutral-500 text-center py-4">
                No semantic differences detected between these entities.
              </div>
            ) : (
              <table className="w-full text-xs font-mono border-collapse">
                <thead>
                  <tr className="border-b border-neutral-300 dark:border-neutral-800 text-left text-neutral-500">
                    <th className="py-1 px-2">Path</th>
                    <th className="py-1 px-2">Status</th>
                    <th className="py-1 px-2">Left Value</th>
                    <th className="py-1 px-2">Right Value</th>
                  </tr>
                </thead>
                <tbody>
                  {diffResult.items.map((item, idx) => (
                    <tr
                      key={idx}
                      className="border-b border-neutral-200 dark:border-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-900/60"
                    >
                      <td className="py-1 px-2 text-blue-600 dark:text-blue-400 font-semibold">
                        {item.keyPath}
                      </td>
                      <td className="py-1 px-2">
                        <span
                          className={`px-1.5 py-0.2 rounded text-[10px] font-bold uppercase ${
                            item.status === 'added'
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                              : item.status === 'removed'
                              ? 'bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300'
                              : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="py-1 px-2 text-neutral-600 dark:text-neutral-400 max-w-xs truncate">
                        {String(item.leftValue ?? '')}
                      </td>
                      <td className="py-1 px-2 text-neutral-800 dark:text-neutral-200 max-w-xs truncate">
                        {String(item.rightValue ?? '')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
