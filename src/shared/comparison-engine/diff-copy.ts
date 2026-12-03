export interface DiffChunk {
  id: string;
  originalStart: number;
  originalEnd: number;
  modifiedStart: number;
  modifiedEnd: number;
  isAlignmentGap?: boolean;
  isWhitespaceOnly?: boolean;
}

/**
 * Normalizes Monaco getLineChanges() into clean DiffChunk items.
 * When origModel and modModel are provided, detects pure indentation/whitespace-only differences.
 */
export function normalizeLineChanges(
  changes: any[] | null | undefined,
  origModel?: any,
  modModel?: any
): DiffChunk[] {
  if (!changes || !Array.isArray(changes)) return [];

  return changes.map((c, idx) => {
    const isGap =
      c.originalEndLineNumber === 0 ||
      c.modifiedEndLineNumber === 0 ||
      c.originalStartLineNumber === 0 ||
      c.modifiedStartLineNumber === 0;

    let isWhitespaceOnly = false;
    if (!isGap && origModel && modModel) {
      const origCount = c.originalEndLineNumber - c.originalStartLineNumber + 1;
      const modCount = c.modifiedEndLineNumber - c.modifiedStartLineNumber + 1;
      if (origCount > 0 && origCount === modCount) {
        let allTrimEqual = true;
        for (let offset = 0; offset < origCount; offset++) {
          const oLine = c.originalStartLineNumber + offset;
          const mLine = c.modifiedStartLineNumber + offset;
          if (oLine > origModel.getLineCount() || mLine > modModel.getLineCount()) {
            allTrimEqual = false;
            break;
          }
          const oText = origModel.getLineContent(oLine);
          const mText = modModel.getLineContent(mLine);
          if (oText.trim() !== mText.trim()) {
            allTrimEqual = false;
            break;
          }
        }
        isWhitespaceOnly = allTrimEqual;
      }
    }

    return {
      id: `chunk_${idx}_${c.originalStartLineNumber}_${c.modifiedStartLineNumber}`,
      originalStart: c.originalStartLineNumber,
      originalEnd: c.originalEndLineNumber,
      modifiedStart: c.modifiedStartLineNumber,
      modifiedEnd: c.modifiedEndLineNumber,
      isAlignmentGap: isGap,
      isWhitespaceOnly,
    };
  });
}

/**
 * Finds the diff chunk containing the given buffer line number.
 * Physical buffer lines only belong to a chunk if the chunk actually contains text on that side.
 * For alignment gaps (empty spaces where a chunk has 0 lines), use findChunkAtGap().
 */
export function findChunkAtLine(
  chunks: DiffChunk[],
  line: number,
  side: 'left' | 'right'
): DiffChunk | null {
  if (!chunks.length || line <= 0) return null;

  for (const c of chunks) {
    if (side === 'left') {
      const hasContent = c.originalStart > 0 && c.originalEnd >= c.originalStart;
      if (hasContent && line >= c.originalStart && line <= c.originalEnd) {
        return c;
      }
    } else {
      const hasContent = c.modifiedStart > 0 && c.modifiedEnd >= c.modifiedStart;
      if (hasContent && line >= c.modifiedStart && line <= c.modifiedEnd) {
        return c;
      }
    }
  }

  return null;
}

/**
 * Finds the closest diff chunk to a given line number (used for snapping click or jump)
 * Supports an optional maxDistance to prevent snapping across large unrelated distances.
 */
export function findClosestChunk(
  chunks: DiffChunk[],
  line: number,
  side: 'left' | 'right',
  maxDistance?: number
): DiffChunk | null {
  if (!chunks.length || line <= 0) return null;
  const direct = findChunkAtLine(chunks, line, side);
  if (direct) return direct;

  let closest: DiffChunk | null = null;
  let minDistance = Infinity;

  for (const c of chunks) {
    let targetStart = 0;
    if (side === 'left') {
      targetStart = c.originalStart > 0 ? c.originalStart : c.modifiedStart;
    } else {
      targetStart = c.modifiedStart > 0 ? c.modifiedStart : c.originalStart;
    }
    const dist = Math.abs(line - targetStart);
    if (dist < minDistance && (maxDistance === undefined || dist <= maxDistance)) {
      minDistance = dist;
      closest = c;
    }
  }

  return closest;
}

/**
 * Locates the diff chunk corresponding to an alignment gap (empty space).
 * In Beyond Compare: when an empty space is clicked on the right, it maps
 * to the chunk where modifiedEnd === 0 (or modifiedStart aligns with the gap).
 */
export function findChunkAtGap(
  chunks: DiffChunk[],
  afterLine: number,
  gapSide: 'left' | 'right'
): DiffChunk | null {
  if (!Array.isArray(chunks) || chunks.length === 0) return null;

  for (const c of chunks) {
    if (gapSide === 'right') {
      // Gap on right editor: left has content, right is empty or insertion gap
      const isRightGap = c.modifiedEnd === 0 || c.modifiedEnd < c.modifiedStart;
      if (isRightGap) {
        if (
          c.modifiedStart === afterLine ||
          c.modifiedStart === afterLine + 1 ||
          Math.abs(c.modifiedStart - afterLine) <= 1
        ) {
          return c;
        }
      }
    } else {
      // Gap on left editor: right has content, left is empty or insertion gap
      const isLeftGap = c.originalEnd === 0 || c.originalEnd < c.originalStart;
      if (isLeftGap) {
        if (
          c.originalStart === afterLine ||
          c.originalStart === afterLine + 1 ||
          Math.abs(c.originalStart - afterLine) <= 1
        ) {
          return c;
        }
      }
    }
  }

  // Fallback: match any chunk that spans near afterLine on the gap side
  return findClosestChunk(chunks, Math.max(1, afterLine), gapSide, 1);
}

/**
 * Splices lines from source text into target text at exact 1-based line positions.
 * Used for direct paragraph copy and mouse range selections.
 */
export function spliceLines(
  sourceText: string,
  targetText: string,
  sourceStartLine: number,
  sourceEndLine: number,
  targetStartLine: number,
  targetEndLine: number
): string {
  const sourceLines = sourceText.split(/\r?\n/);
  const targetLines = targetText.split(/\r?\n/);

  // Extract source lines (1-based to 0-based)
  const actualSourceEnd = sourceEndLine >= sourceStartLine && sourceStartLine > 0 ? sourceEndLine : sourceStartLine;
  const startIdx = Math.max(0, sourceStartLine - 1);
  const endIdx = Math.max(startIdx, actualSourceEnd);
  const extracted = sourceStartLine > 0 ? sourceLines.slice(startIdx, endIdx) : [];

  // Determine target splice index and delete count
  const insertIndex = targetStartLine > 0 ? Math.min(targetStartLine - 1, targetLines.length) : targetLines.length;
  const deleteCount =
    targetEndLine >= targetStartLine && targetStartLine > 0
      ? targetEndLine - targetStartLine + 1
      : targetEndLine === 0
      ? 0
      : 1;

  targetLines.splice(insertIndex, deleteCount, ...extracted);
  return targetLines.join('\n');
}

export interface ChunkCopyRange {
  startLine: number;
  endLine: number;
}

/**
 * Synchronously removes a resolved diff chunk mapping from Monaco's internal _diffModel reactive observable.
 * 
 * Monaco 0.52 DiffEditor Architecture Fix:
 * When text is inserted or deleted, Microsoft's diff debouncer waits 200ms before recalculating diffs in a WebWorker.
 * During this 200ms window, Monaco's internal DiffEditorViewZones derived observable continues reading the OLD mappings,
 * which keeps phantom alignment gap ViewZones rendered.
 * This caused:
 *   (a) when transferring L -> R, newly inserted lines were rendered below the 22px ViewZone (dropping down a line),
 *       and then snapping up when the worker finished.
 *   (b) when copying empty space R -> L (deleting lines on Left), the Right editor retained its 22px ViewZone
 *       for 200ms while Left collapsed, causing an asymmetrical vertical jump.
 * 
 * By synchronously updating Monaco's _diffModel reactive observable on the exact frame of the edit,
 * Monaco recomputes view zones synchronously with ZERO jerk and ZERO jump.
 */
export function synchronouslyResolveDiffChunkInMonaco(
  diffEditor: any,
  chunk?: DiffChunk | null,
  targetLine?: number,
  isOriginalTarget?: boolean
): void {
  if (!diffEditor) return;
  try {
    const diffModel = typeof diffEditor._diffModel?.get === 'function' ? diffEditor._diffModel.get() : diffEditor._diffModel;
    if (!diffModel || !diffModel._diff || typeof diffModel._diff.get !== 'function' || typeof diffModel._diff.set !== 'function') {
      return;
    }

    const currentDiff = diffModel._diff.get();
    if (!currentDiff || !Array.isArray(currentDiff.mappings) || currentDiff.mappings.length === 0) {
      return;
    }

    const remainingMappings = currentDiff.mappings.filter((m: any) => {
      const orig = m.lineRangeMapping?.original;
      const mod = m.lineRangeMapping?.modified;
      if (!orig || !mod) return true;

      if (chunk) {
        const isOrigGap = chunk.originalEnd === 0;
        const matchOrig = isOrigGap
          ? (orig.length === 0 && (
              orig.startLineNumber === chunk.originalStart ||
              orig.startLineNumber === chunk.originalStart + 1 ||
              (chunk.originalStart <= 1 && orig.startLineNumber <= 1)
            ))
          : (
              orig.startLineNumber === chunk.originalStart ||
              (chunk.originalEnd > 0 && orig.endLineNumberExclusive === chunk.originalEnd + 1)
            );

        const isModGap = chunk.modifiedEnd === 0;
        const matchMod = isModGap
          ? (mod.length === 0 && (
              mod.startLineNumber === chunk.modifiedStart ||
              mod.startLineNumber === chunk.modifiedStart + 1 ||
              (chunk.modifiedStart <= 1 && mod.startLineNumber <= 1)
            ))
          : (
              mod.startLineNumber === chunk.modifiedStart ||
              (chunk.modifiedEnd > 0 && mod.endLineNumberExclusive === chunk.modifiedEnd + 1)
            );

        if (matchOrig && matchMod) {
          return false;
        }
      }

      if (targetLine !== undefined && targetLine !== null) {
        if (isOriginalTarget) {
          if (orig.startLineNumber === targetLine || (orig.startLineNumber <= targetLine && orig.endLineNumberExclusive > targetLine)) {
            return false;
          }
        } else {
          if (mod.startLineNumber === targetLine || (mod.startLineNumber <= targetLine && mod.endLineNumberExclusive > targetLine)) {
            return false;
          }
        }
      }

      return true;
    });

    if (remainingMappings.length !== currentDiff.mappings.length) {
      const newDiffState = {
        ...currentDiff,
        mappings: remainingMappings,
        identical: remainingMappings.length === 0,
      };
      diffModel._diff.set(newDiffState, undefined);
    }
  } catch {
    // Non-fatal safety guard
  }
}

/**
 * Synchronously collapses and removes any Monaco diff alignment view zones (whitespaces) at or adjacent to
 * the target line in the given editor before and during an edit operation.
 * 
 * Crucial Fix for Monaco Diff Worker Jerk:
 * Monaco's diff worker runs asynchronously. If a line is inserted into a gap while the ViewZone
 * is still registered in Monaco's linesLayout, Monaco renders the new line below the ViewZone (e.g. Line 2).
 * Then, 150-300ms later when the worker diff finishes, Monaco deletes the ViewZone and the line snaps up ("jerk").
 * 
 * By collapsing the whitespace height to 0 synchronously via Monaco's viewLayout.changeWhitespace AND
 * hiding the ViewZone DOM element immediately BEFORE pushEditOperations, Monaco renders the new line
 * directly at the gap location from frame 1 with ZERO jerk and ZERO jump.
 */
export function collapseEditorGapViewZones(editor: any, targetAfterLine?: number): void {
  if (!editor) return;
  try {
    // If a DiffEditor instance was passed, collapse on both original and modified editors
    if (typeof editor.getOriginalEditor === 'function' && typeof editor.getModifiedEditor === 'function') {
      collapseEditorGapViewZones(editor.getOriginalEditor(), targetAfterLine);
      collapseEditorGapViewZones(editor.getModifiedEditor(), targetAfterLine);
      return;
    }
    // 1. Monaco CodeEditor internal ViewZones: set delegate height to 0 and layoutZone to collapse linesLayout immediately
    const viewZonesPart = editor._view?._viewZones || editor._view?.viewZones || editor._viewZones;
    if (viewZonesPart && viewZonesPart._zones && typeof editor.changeViewZones === 'function') {
      editor.changeViewZones((accessor: any) => {
        for (const key of Object.keys(viewZonesPart._zones)) {
          const zone = viewZonesPart._zones[key];
          if (!zone) continue;
          const delegate = zone.delegate;
          const afterLine = delegate?.afterLineNumber ?? zone.afterLineNumber;
          if (
            targetAfterLine === undefined ||
            targetAfterLine < 0 ||
            Math.abs(afterLine - targetAfterLine) <= 1
          ) {
            if (delegate) {
              delegate.heightInPx = 0;
              delegate.heightInLines = 0;
              if (delegate.domNode?.style) {
                delegate.domNode.style.height = '0px';
                delegate.domNode.style.display = 'none';
                delegate.domNode.style.opacity = '0';
                if (typeof delegate.domNode.style.setProperty === 'function') {
                  try {
                    delegate.domNode.style.setProperty('height', '0px', 'important');
                    delegate.domNode.style.setProperty('display', 'none', 'important');
                    delegate.domNode.style.setProperty('opacity', '0', 'important');
                  } catch {
                    // ignore
                  }
                }
              }
            }
            if (zone.domNode?.domNode?.style) {
              zone.domNode.domNode.style.height = '0px';
              zone.domNode.domNode.style.display = 'none';
              zone.domNode.domNode.style.opacity = '0';
              if (typeof zone.domNode.domNode.style.setProperty === 'function') {
                try {
                  zone.domNode.domNode.style.setProperty('height', '0px', 'important');
                  zone.domNode.domNode.style.setProperty('display', 'none', 'important');
                  zone.domNode.domNode.style.setProperty('opacity', '0', 'important');
                } catch {
                  // ignore
                }
              }
            }
            if (zone.marginDomNode?.domNode?.style) {
              zone.marginDomNode.domNode.style.height = '0px';
              zone.marginDomNode.domNode.style.display = 'none';
              if (typeof zone.marginDomNode.domNode.style.setProperty === 'function') {
                try {
                  zone.marginDomNode.domNode.style.setProperty('height', '0px', 'important');
                  zone.marginDomNode.domNode.style.setProperty('display', 'none', 'important');
                } catch {
                  // ignore
                }
              }
            }
            try {
              accessor.layoutZone(key);
            } catch {
              // ignore
            }
            try {
              accessor.removeZone(key);
            } catch {
              // ignore
            }
          }
        }
      });
    }

    // 2. Monaco CodeEditor API: getWhitespaces() & changeViewZones()
    const viewModel = typeof editor._getViewModel === 'function' ? editor._getViewModel() : editor._modelData?.viewModel;
    const viewLayout = viewModel?.viewLayout || editor._view?.viewLayout;
    const whitespaces =
      typeof editor.getWhitespaces === 'function'
        ? editor.getWhitespaces()
        : viewLayout && typeof viewLayout.getWhitespaces === 'function'
        ? viewLayout.getWhitespaces()
        : [];

    if (Array.isArray(whitespaces) && whitespaces.length > 0 && typeof editor.changeViewZones === 'function') {
      const matchingIds: string[] = [];
      for (const ws of whitespaces) {
        if (!ws || ws.id === undefined) continue;
        if (
          targetAfterLine === undefined ||
          targetAfterLine < 0 ||
          Math.abs(ws.afterLineNumber - targetAfterLine) <= 1
        ) {
          matchingIds.push(ws.id);
        }
      }
      if (matchingIds.length > 0) {
        editor.changeViewZones((accessor: any) => {
          for (const id of matchingIds) {
            try {
              accessor.removeZone(id);
            } catch {
              // ignore
            }
          }
        });
      }
    }

    // 3. Monaco internal linesLayout whitespace collapse (synchronously sets height to 0)
    if (viewLayout && typeof viewLayout.changeWhitespace === 'function') {
      if (Array.isArray(whitespaces) && whitespaces.length > 0) {
        viewLayout.changeWhitespace((accessor: any) => {
          for (const ws of whitespaces) {
            if (!ws || ws.id === undefined) continue;
            if (
              targetAfterLine === undefined ||
              targetAfterLine < 0 ||
              Math.abs(ws.afterLineNumber - targetAfterLine) <= 1
            ) {
              if (typeof accessor.changeOneWhitespace === 'function') {
                try {
                  accessor.changeOneWhitespace(ws.id, ws.afterLineNumber, 0);
                } catch {
                  // ignore
                }
              }
              if (typeof accessor.removeWhitespace === 'function') {
                try {
                  accessor.removeWhitespace(ws.id);
                } catch {
                  // ignore
                }
              }
            }
          }
        });
      }
    }

    // 4. Synchronous cleanup of targeted view-zone and active gap elements in DOM
    const domNode = typeof editor.getDomNode === 'function' ? editor.getDomNode() : null;
    if (domNode) {
      const vzElements = domNode.querySelectorAll('.view-zone, .margin-view-zones > div, [monaco-view-zone], .diffx-active-gap-target');
      vzElements.forEach((el: any) => {
        if (!el?.style) return;
        let shouldCollapse = targetAfterLine === undefined || targetAfterLine < 0 || el.classList?.contains('diffx-active-gap-target');
        if (!shouldCollapse && targetAfterLine !== undefined) {
          const topPx = parseFloat(el.style.top || '0');
          const approxLine = Math.round(topPx / 22);
          if (Math.abs(approxLine - targetAfterLine) <= 1) {
            shouldCollapse = true;
          }
        }

        if (shouldCollapse) {
          el.style.height = '0px';
          el.style.display = 'none';
          el.style.opacity = '0';
          if (typeof el.style.setProperty === 'function') {
            try {
              el.style.setProperty('height', '0px', 'important');
              el.style.setProperty('display', 'none', 'important');
              el.style.setProperty('opacity', '0', 'important');
            } catch {
              // ignore
            }
          }
        }
      });
    }
  } catch {
    // Non-fatal safety guard
  }
}

/**
 * Executes Left-to-Right chunk copy directly within Monaco editor models.
 * Accurately handles replacements, insertions into gaps, and clean deletions.
 */
export function executeChunkCopyL2R(
  originalModel: any,
  modifiedModel: any,
  chunk: DiffChunk,
  outRange?: ChunkCopyRange,
  targetEditor?: any,
  sourceEditor?: any,
  diffEditor?: any
): boolean {
  if (!originalModel || !modifiedModel) return false;

  const leftLineCount = originalModel.getLineCount();
  const rightLineCount = modifiedModel.getLineCount();

  const hasLeftContent = chunk.originalStart > 0 && chunk.originalEnd >= chunk.originalStart;
  let textToInsert = '';
  let leftInsertedLineCount = 0;

  if (hasLeftContent) {
    const startLine = Math.min(chunk.originalStart, leftLineCount);
    const endLine = Math.min(chunk.originalEnd, leftLineCount);
    textToInsert = originalModel.getValueInRange({
      startLineNumber: startLine,
      startColumn: 1,
      endLineNumber: endLine,
      endColumn: originalModel.getLineMaxColumn(endLine),
    });
    leftInsertedLineCount = endLine - startLine + 1;
  }

  const hasRightLines = chunk.modifiedStart > 0 && chunk.modifiedEnd >= chunk.modifiedStart;

  // Synchronously resolve in diffEditor's reactive model
  if (diffEditor) {
    synchronouslyResolveDiffChunkInMonaco(diffEditor, chunk, chunk.modifiedStart, false);
  }

  // Collapse view zones in target and source editors BEFORE applying edits to prevent any vertical bounce
  if (targetEditor) {
    collapseEditorGapViewZones(targetEditor, chunk.modifiedStart);
  }
  if (sourceEditor) {
    collapseEditorGapViewZones(sourceEditor, chunk.originalStart);
  }

  // Case 1: Both sides have content -> Direct replacement of target lines
  if (hasLeftContent && hasRightLines) {
    const startLine = Math.min(chunk.modifiedStart, rightLineCount);
    const endLine = Math.min(chunk.modifiedEnd, rightLineCount);
    const range = {
      startLineNumber: startLine,
      startColumn: 1,
      endLineNumber: endLine,
      endColumn: modifiedModel.getLineMaxColumn(endLine),
    };
    modifiedModel.pushEditOperations([], [{ range, text: textToInsert }], () => null);
    if (outRange) {
      outRange.startLine = startLine;
      outRange.endLine = startLine + leftInsertedLineCount - 1;
    }
    return true;
  }

  // Case 2: Left has content, Right is a gap -> Insert cleanly into the gap
  if (hasLeftContent && !hasRightLines) {
    if (chunk.modifiedStart === 0 || rightLineCount === 0) {
      // Gap is before line 1 (start of file)
      const range = {
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: 1,
      };
      const content = rightLineCount > 0 ? textToInsert + '\n' : textToInsert;
      modifiedModel.pushEditOperations([], [{ range, text: content }], () => null);
      if (outRange) {
        outRange.startLine = 1;
        outRange.endLine = leftInsertedLineCount;
      }
    } else if (chunk.modifiedStart >= rightLineCount) {
      // Gap is after the last line of the right file
      const lastLine = rightLineCount;
      const lastCol = modifiedModel.getLineMaxColumn(lastLine);
      const range = {
        startLineNumber: lastLine,
        startColumn: lastCol,
        endLineNumber: lastLine,
        endColumn: lastCol,
      };
      modifiedModel.pushEditOperations([], [{ range, text: '\n' + textToInsert }], () => null);
      if (outRange) {
        outRange.startLine = lastLine + 1;
        outRange.endLine = lastLine + leftInsertedLineCount;
      }
    } else {
      // Gap is between chunk.modifiedStart and chunk.modifiedStart + 1
      const insertLine = chunk.modifiedStart + 1;
      const range = {
        startLineNumber: insertLine,
        startColumn: 1,
        endLineNumber: insertLine,
        endColumn: 1,
      };
      modifiedModel.pushEditOperations([], [{ range, text: textToInsert + '\n' }], () => null);
      if (outRange) {
        outRange.startLine = insertLine;
        outRange.endLine = insertLine + leftInsertedLineCount - 1;
      }
    }
    return true;
  }

  // Case 3: Left is a gap, Right has content -> Delete cleanly from Right
  if (!hasLeftContent && hasRightLines) {
    const startLine = Math.min(chunk.modifiedStart, rightLineCount);
    const endLine = Math.min(chunk.modifiedEnd, rightLineCount);

    if (startLine === 1 && endLine >= rightLineCount) {
      const range = {
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: rightLineCount,
        endColumn: modifiedModel.getLineMaxColumn(rightLineCount),
      };
      modifiedModel.pushEditOperations([], [{ range, text: '' }], () => null);
      if (outRange) {
        outRange.startLine = 1;
        outRange.endLine = 1;
      }
    } else if (startLine === 1) {
      const range = {
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: endLine + 1,
        endColumn: 1,
      };
      modifiedModel.pushEditOperations([], [{ range, text: '' }], () => null);
      if (outRange) {
        outRange.startLine = 1;
        outRange.endLine = 1;
      }
    } else {
      const prevLine = startLine - 1;
      const prevCol = modifiedModel.getLineMaxColumn(prevLine);
      const range = {
        startLineNumber: prevLine,
        startColumn: prevCol,
        endLineNumber: endLine,
        endColumn: modifiedModel.getLineMaxColumn(endLine),
      };
      modifiedModel.pushEditOperations([], [{ range, text: '' }], () => null);
      if (outRange) {
        outRange.startLine = prevLine;
        outRange.endLine = prevLine;
      }
    }
    return true;
  }

  return false;
}

/**
 * Executes Right-to-Left chunk copy directly within Monaco editor models.
 * Accurately handles replacements, insertions into gaps, and clean deletions.
 */
export function executeChunkCopyR2L(
  originalModel: any,
  modifiedModel: any,
  chunk: DiffChunk,
  outRange?: ChunkCopyRange,
  targetEditor?: any,
  sourceEditor?: any,
  diffEditor?: any
): boolean {
  if (!originalModel || !modifiedModel) return false;

  const leftLineCount = originalModel.getLineCount();
  const rightLineCount = modifiedModel.getLineCount();

  const hasRightContent = chunk.modifiedStart > 0 && chunk.modifiedEnd >= chunk.modifiedStart;
  let textToInsert = '';
  let rightInsertedLineCount = 0;

  if (hasRightContent) {
    const startLine = Math.min(chunk.modifiedStart, rightLineCount);
    const endLine = Math.min(chunk.modifiedEnd, rightLineCount);
    textToInsert = modifiedModel.getValueInRange({
      startLineNumber: startLine,
      startColumn: 1,
      endLineNumber: endLine,
      endColumn: modifiedModel.getLineMaxColumn(endLine),
    });
    rightInsertedLineCount = endLine - startLine + 1;
  }

  const hasLeftLines = chunk.originalStart > 0 && chunk.originalEnd >= chunk.originalStart;

  // Synchronously resolve in diffEditor's reactive model
  if (diffEditor) {
    synchronouslyResolveDiffChunkInMonaco(diffEditor, chunk, chunk.originalStart, true);
  }

  // Collapse view zones in target and source editors BEFORE applying edits to prevent any vertical bounce
  if (targetEditor) {
    collapseEditorGapViewZones(targetEditor, chunk.originalStart);
  }
  if (sourceEditor) {
    collapseEditorGapViewZones(sourceEditor, chunk.modifiedStart);
  }

  // Case 1: Both sides have content -> Direct replacement of target lines
  if (hasRightContent && hasLeftLines) {
    const startLine = Math.min(chunk.originalStart, leftLineCount);
    const endLine = Math.min(chunk.originalEnd, leftLineCount);
    const range = {
      startLineNumber: startLine,
      startColumn: 1,
      endLineNumber: endLine,
      endColumn: originalModel.getLineMaxColumn(endLine),
    };
    originalModel.pushEditOperations([], [{ range, text: textToInsert }], () => null);
    if (outRange) {
      outRange.startLine = startLine;
      outRange.endLine = startLine + rightInsertedLineCount - 1;
    }
    return true;
  }

  // Case 2: Right has content, Left is a gap -> Insert cleanly into the gap
  if (hasRightContent && !hasLeftLines) {
    if (chunk.originalStart === 0 || leftLineCount === 0) {
      const range = {
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: 1,
      };
      const content = leftLineCount > 0 ? textToInsert + '\n' : textToInsert;
      originalModel.pushEditOperations([], [{ range, text: content }], () => null);
      if (outRange) {
        outRange.startLine = 1;
        outRange.endLine = rightInsertedLineCount;
      }
    } else if (chunk.originalStart >= leftLineCount) {
      const lastLine = leftLineCount;
      const lastCol = originalModel.getLineMaxColumn(lastLine);
      const range = {
        startLineNumber: lastLine,
        startColumn: lastCol,
        endLineNumber: lastLine,
        endColumn: lastCol,
      };
      originalModel.pushEditOperations([], [{ range, text: '\n' + textToInsert }], () => null);
      if (outRange) {
        outRange.startLine = lastLine + 1;
        outRange.endLine = lastLine + rightInsertedLineCount;
      }
    } else {
      const insertLine = chunk.originalStart + 1;
      const range = {
        startLineNumber: insertLine,
        startColumn: 1,
        endLineNumber: insertLine,
        endColumn: 1,
      };
      originalModel.pushEditOperations([], [{ range, text: textToInsert + '\n' }], () => null);
      if (outRange) {
        outRange.startLine = insertLine;
        outRange.endLine = insertLine + rightInsertedLineCount - 1;
      }
    }
    return true;
  }

  // Case 3: Right is a gap, Left has content -> Delete cleanly from Left
  if (!hasRightContent && hasLeftLines) {
    const startLine = Math.min(chunk.originalStart, leftLineCount);
    const endLine = Math.min(chunk.originalEnd, leftLineCount);

    if (startLine === 1 && endLine >= leftLineCount) {
      const range = {
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: leftLineCount,
        endColumn: originalModel.getLineMaxColumn(leftLineCount),
      };
      originalModel.pushEditOperations([], [{ range, text: '' }], () => null);
      if (outRange) {
        outRange.startLine = 1;
        outRange.endLine = 1;
      }
    } else if (startLine === 1) {
      const range = {
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: endLine + 1,
        endColumn: 1,
      };
      originalModel.pushEditOperations([], [{ range, text: '' }], () => null);
      if (outRange) {
        outRange.startLine = 1;
        outRange.endLine = 1;
      }
    } else {
      const prevLine = startLine - 1;
      const prevCol = originalModel.getLineMaxColumn(prevLine);
      const range = {
        startLineNumber: prevLine,
        startColumn: prevCol,
        endLineNumber: endLine,
        endColumn: originalModel.getLineMaxColumn(endLine),
      };
      originalModel.pushEditOperations([], [{ range, text: '' }], () => null);
      if (outRange) {
        outRange.startLine = prevLine;
        outRange.endLine = prevLine;
      }
    }
    return true;
  }

  return false;
}

export interface HiddenRange {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

/**
 * Computes all unchanged (identical) line ranges between diff chunks.
 * Used for "Diffs Only" view filter to hide matching lines and show ONLY differences.
 */
export function computeUnchangedRanges(
  chunks: DiffChunk[],
  totalLines: number,
  side: 'left' | 'right',
  contextLines: number = 0
): HiddenRange[] {
  if (totalLines <= 0) return [];
  if (!chunks.length) {
    return [{ startLineNumber: 1, startColumn: 1, endLineNumber: totalLines, endColumn: 1 }];
  }

  const ranges = chunks
    .map((c) => {
      const s = side === 'left' ? c.originalStart : c.modifiedStart;
      const e = side === 'left' ? c.originalEnd : c.modifiedEnd;
      if (s > 0 && e >= s) {
        return {
          start: Math.max(1, s - contextLines),
          end: Math.min(totalLines, e + contextLines),
        };
      }
      // If it's a gap on this side (e.g. s is anchor line, e is 0)
      if (s > 0 && e === 0) {
        return {
          start: Math.max(1, s - contextLines),
          end: Math.min(totalLines, s + 1 + contextLines),
        };
      }
      // If s === 0 and e === 0 (gap before line 1)
      if (s === 0 && e === 0) {
        return {
          start: 1,
          end: Math.min(totalLines, 1 + contextLines),
        };
      }
      return null;
    })
    .filter((r): r is { start: number; end: number } => r !== null)
    .sort((a, b) => a.start - b.start);

  const mergedRanges: { start: number; end: number }[] = [];
  for (const r of ranges) {
    if (!mergedRanges.length) {
      mergedRanges.push({ ...r });
    } else {
      const last = mergedRanges[mergedRanges.length - 1];
      if (r.start <= last.end + 1) {
        last.end = Math.max(last.end, r.end);
      } else {
        mergedRanges.push({ ...r });
      }
    }
  }

  const unchanged: HiddenRange[] = [];
  let currentLine = 1;

  for (const r of mergedRanges) {
    if (r.start > currentLine) {
      unchanged.push({
        startLineNumber: currentLine,
        startColumn: 1,
        endLineNumber: r.start - 1,
        endColumn: 1,
      });
    }
    currentLine = Math.max(currentLine, r.end + 1);
  }

  if (currentLine <= totalLines) {
    unchanged.push({
      startLineNumber: currentLine,
      startColumn: 1,
      endLineNumber: totalLines,
      endColumn: 1,
    });
  }

  return unchanged;
}

/**
 * Computes all difference line ranges.
 * Used for "Same Only" view filter to hide differences and show ONLY matching lines.
 */
export function computeDiffRanges(
  chunks: DiffChunk[],
  side: 'left' | 'right'
): HiddenRange[] {
  const ranges = chunks
    .map((c) => {
      const s = side === 'left' ? c.originalStart : c.modifiedStart;
      const e = side === 'left' ? c.originalEnd : c.modifiedEnd;
      if (s > 0 && e >= s) {
        return { start: s, end: e };
      }
      return null;
    })
    .filter((r): r is { start: number; end: number } => r !== null)
    .sort((a, b) => a.start - b.start);

  const merged: HiddenRange[] = [];
  for (const r of ranges) {
    if (!merged.length) {
      merged.push({ startLineNumber: r.start, startColumn: 1, endLineNumber: r.end, endColumn: 1 });
    } else {
      const last = merged[merged.length - 1];
      if (r.start <= last.endLineNumber + 1) {
        last.endLineNumber = Math.max(last.endLineNumber, r.end);
      } else {
        merged.push({ startLineNumber: r.start, startColumn: 1, endLineNumber: r.end, endColumn: 1 });
      }
    }
  }

  return merged;
}

/**
 * Maps a 1-based line number from one side (left or right) to the corresponding
 * 1-based line number on the opposite side based on all diff chunks between them.
 * Accounts for all line count deltas caused by diff insertions, deletions, and modifications above this line.
 */
export function mapLineNumber(
  chunks: DiffChunk[],
  line: number,
  fromSide: 'left' | 'right'
): number {
  if (line <= 0) return 0;
  if (!chunks || !chunks.length) return line;

  const sorted = [...chunks].sort((a, b) => {
    const aStart = fromSide === 'left' ? (a.originalStart || a.modifiedStart) : (a.modifiedStart || a.originalStart);
    const bStart = fromSide === 'left' ? (b.originalStart || b.modifiedStart) : (b.modifiedStart || b.originalStart);
    return aStart - bStart;
  });

  let delta = 0;

  for (const c of sorted) {
    const sStart = fromSide === 'left' ? c.originalStart : c.modifiedStart;
    const sEnd = fromSide === 'left' ? c.originalEnd : c.modifiedEnd;
    const tStart = fromSide === 'left' ? c.modifiedStart : c.originalStart;
    const tEnd = fromSide === 'left' ? c.modifiedEnd : c.originalEnd;

    const sCount = (sStart > 0 && sEnd >= sStart) ? (sEnd - sStart + 1) : 0;
    const tCount = (tStart > 0 && tEnd >= tStart) ? (tEnd - tStart + 1) : 0;

    // Check if line falls strictly before this chunk
    if (sCount > 0 && line < sStart) {
      return Math.max(0, line + delta);
    }
    if (sCount === 0 && line <= sStart) {
      return Math.max(0, line + delta);
    }

    // Check if line falls inside this chunk
    if (sCount > 0 && line >= sStart && line <= sEnd) {
      const offset = line - sStart;
      if (tCount > 0) {
        if (offset < tCount) {
          return tStart + offset;
        } else {
          return tEnd;
        }
      } else {
        return Math.max(0, tStart);
      }
    }

    // Line is after this chunk: accumulate delta
    delta += (tCount - sCount);
  }

  return Math.max(0, line + delta);
}

export interface AlignedLineNumbers {
  leftLineNumber: number | null;
  rightLineNumber: number | null;
}

/**
 * Calculates aligned line numbers for both Left and Right sides based on diff chunks.
 * Handles:
 * - Outside any diff chunk (identical blocks): uses mapLineNumber to compute aligned opposite line.
 * - Inside a diff chunk: maps offset within the chunk if the opposite side has content; if the
 *   opposite side is an alignment gap or shorter than the offset, sets null (empty space).
 */
export function getAlignedLineNumbers(
  chunks: DiffChunk[],
  line: number,
  side: 'left' | 'right'
): AlignedLineNumbers {
  if (line <= 0) {
    return { leftLineNumber: null, rightLineNumber: null };
  }

  const chunk = findChunkAtLine(chunks, line, side);
  if (!chunk) {
    if (side === 'left') {
      const right = mapLineNumber(chunks, line, 'left');
      return {
        leftLineNumber: line,
        rightLineNumber: right > 0 ? right : null,
      };
    } else {
      const left = mapLineNumber(chunks, line, 'right');
      return {
        leftLineNumber: left > 0 ? left : null,
        rightLineNumber: line,
      };
    }
  }

  if (side === 'left') {
    const offset = line - chunk.originalStart;
    const modCount = chunk.modifiedStart > 0 && chunk.modifiedEnd >= chunk.modifiedStart
      ? chunk.modifiedEnd - chunk.modifiedStart + 1
      : 0;

    let rightLine: number | null = null;
    if (modCount > 0) {
      if (offset < modCount) {
        rightLine = chunk.modifiedStart + offset;
      } else {
        rightLine = null;
      }
    } else {
      rightLine = null;
    }

    return {
      leftLineNumber: line,
      rightLineNumber: rightLine,
    };
  } else {
    const offset = line - chunk.modifiedStart;
    const origCount = chunk.originalStart > 0 && chunk.originalEnd >= chunk.originalStart
      ? chunk.originalEnd - chunk.originalStart + 1
      : 0;

    let leftLine: number | null = null;
    if (origCount > 0) {
      if (offset < origCount) {
        leftLine = chunk.originalStart + offset;
      } else {
        leftLine = null;
      }
    } else {
      leftLine = null;
    }

    return {
      leftLineNumber: leftLine,
      rightLineNumber: line,
    };
  }
}

/**
 * Maps the line immediately before the source selection to the corresponding
 * line on the target side.
 */
export function mapTargetAfterLine(
  chunks: DiffChunk[],
  line: number,
  fromSide: 'left' | 'right'
): number {
  if (line <= 0) return 0;
  if (!chunks || !chunks.length) return line;

  const sorted = [...chunks].sort((a, b) => {
    const aStart = fromSide === 'left' ? (a.originalStart || a.modifiedStart) : (a.modifiedStart || a.originalStart);
    const bStart = fromSide === 'left' ? (b.originalStart || b.modifiedStart) : (b.modifiedStart || b.originalStart);
    return aStart - bStart;
  });

  let delta = 0;

  for (const c of sorted) {
    const sStart = fromSide === 'left' ? c.originalStart : c.modifiedStart;
    const sEnd = fromSide === 'left' ? c.originalEnd : c.modifiedEnd;
    const tStart = fromSide === 'left' ? c.modifiedStart : c.originalStart;
    const tEnd = fromSide === 'left' ? c.modifiedEnd : c.originalEnd;

    const sCount = (sStart > 0 && sEnd >= sStart) ? (sEnd - sStart + 1) : 0;
    const tCount = (tStart > 0 && tEnd >= tStart) ? (tEnd - tStart + 1) : 0;

    // Line falls strictly before this chunk
    if (sCount > 0 && line < sStart) {
      return Math.max(0, line + delta);
    }
    if (sCount === 0 && line <= sStart) {
      return Math.max(0, line + delta);
    }

    // Line falls inside this chunk
    if (sCount > 0 && line >= sStart && line <= sEnd) {
      const offset = line - sStart;
      if (tCount > 0) {
        if (offset < tCount) {
          return tStart + offset;
        } else {
          return tEnd;
        }
      } else {
        // Target is a gap (tCount === 0)
        return Math.max(0, Math.max(tStart, tEnd));
      }
    }

    // Line is after this chunk: accumulate delta
    delta += (tCount - sCount);
  }

  return Math.max(0, line + delta);
}

/**
 * Maps the line immediately after the source selection to the corresponding
 * first line on the target side that comes strictly after the selection.
 */
export function mapTargetBeforeLine(
  chunks: DiffChunk[],
  line: number,
  fromSide: 'left' | 'right',
  _targetLineCount?: number
): number {
  if (!chunks || !chunks.length) return line;

  const sorted = [...chunks].sort((a, b) => {
    const aStart = fromSide === 'left' ? (a.originalStart || a.modifiedStart) : (a.modifiedStart || a.originalStart);
    const bStart = fromSide === 'left' ? (b.originalStart || b.modifiedStart) : (b.modifiedStart || b.originalStart);
    return aStart - bStart;
  });

  let delta = 0;

  for (const c of sorted) {
    const sStart = fromSide === 'left' ? c.originalStart : c.modifiedStart;
    const sEnd = fromSide === 'left' ? c.originalEnd : c.modifiedEnd;
    const tStart = fromSide === 'left' ? c.modifiedStart : c.originalStart;
    const tEnd = fromSide === 'left' ? c.modifiedEnd : c.originalEnd;

    const sCount = (sStart > 0 && sEnd >= sStart) ? (sEnd - sStart + 1) : 0;
    const tCount = (tStart > 0 && tEnd >= tStart) ? (tEnd - tStart + 1) : 0;

    // Line falls strictly before this chunk
    if (sCount > 0 && line < sStart) {
      return Math.max(1, line + delta);
    }
    if (sCount === 0 && line <= sStart) {
      return Math.max(1, line + delta);
    }

    // Line falls inside this chunk
    if (sCount > 0 && line >= sStart && line <= sEnd) {
      const offset = line - sStart;
      if (tCount > 0) {
        if (offset < tCount) {
          return tStart + offset;
        } else {
          // Beyond the target lines in this chunk: target is in the gap after tEnd
          return tEnd + 1;
        }
      } else {
        // Target is a gap (tCount === 0): first target line after gap is anchor + 1
        return Math.max(tStart, tEnd) + 1;
      }
    }

    // Line is after this chunk: accumulate delta
    delta += (tCount - sCount);
  }

  return Math.max(1, line + delta);
}

/**
 * Copies specifically selected lines from Left (Original) to Right (Modified).
 * Matches Beyond Compare continuous range projection:
 * Calculates the bounding projection of the selection onto the target document:
 * targetAfterLine = sLine === 1 ? 0 : mapTargetAfterLine(chunks, sLine - 1, 'left')
 * targetBeforeLine = eLine >= leftLineCount ? rightLineCount + 1 : mapTargetBeforeLine(chunks, eLine + 1, 'left', rightLineCount)
 * 
 * If targetStart (targetAfterLine + 1) <= targetEnd (targetBeforeLine - 1),
 * replaces existing target lines [targetStart, targetEnd] with selectedText.
 * (e.g. if selection spans across a gap and identical line, it replaces the identical line
 * instead of duplicating it below!).
 * 
 * If targetStart > targetEnd (target side has a gap), inserts selectedText into the gap.
 */
export interface TargetRangeResult {
  isGapInsert: boolean;
  insertAfterLine: number;
  replaceStart: number;
  replaceEnd: number;
}

export interface VisualRow {
  visualRowIndex: number;
  leftLineNumber: number | null;
  rightLineNumber: number | null;
  chunk: DiffChunk | null;
}

/**
 * Builds a 1:1 Visual Alignment Row map pairing every screen line between Left and Right panes.
 * Treats blank alignment spaces (gaps) as discrete virtual slots with null line numbers.
 */
export function buildVisualRowMap(
  leftLineCount: number,
  rightLineCount: number,
  chunks: DiffChunk[]
): VisualRow[] {
  const rows: VisualRow[] = [];
  const sortedChunks = [...chunks].sort((a, b) => {
    const aLeft = a.originalStart > 0 ? a.originalStart : a.modifiedStart;
    const bLeft = b.originalStart > 0 ? b.originalStart : b.modifiedStart;
    return aLeft - bLeft;
  });

  let curLeft = 1;
  let curRight = 1;
  let vIdx = 1;

  for (const c of sortedChunks) {
    const leftAnchor =
      c.originalStart > 0 && c.originalEnd >= c.originalStart
        ? c.originalStart
        : c.originalStart > 0
        ? c.originalStart + 1
        : 1;
    const rightAnchor =
      c.modifiedStart > 0 && c.modifiedEnd >= c.modifiedStart
        ? c.modifiedStart
        : c.modifiedStart > 0
        ? c.modifiedStart + 1
        : 1;

    // Identical lines before this chunk
    while (
      curLeft < leftAnchor &&
      curRight < rightAnchor &&
      curLeft <= leftLineCount &&
      curRight <= rightLineCount
    ) {
      rows.push({
        visualRowIndex: vIdx++,
        leftLineNumber: curLeft,
        rightLineNumber: curRight,
        chunk: null,
      });
      curLeft++;
      curRight++;
    }

    // Process chunk rows
    const leftCount =
      c.originalStart > 0 && c.originalEnd >= c.originalStart
        ? c.originalEnd - c.originalStart + 1
        : 0;
    const rightCount =
      c.modifiedStart > 0 && c.modifiedEnd >= c.modifiedStart
        ? c.modifiedEnd - c.modifiedStart + 1
        : 0;
    const maxRows = Math.max(leftCount, rightCount, 1);

    for (let i = 0; i < maxRows; i++) {
      const leftLine = i < leftCount ? c.originalStart + i : null;
      const rightLine = i < rightCount ? c.modifiedStart + i : null;
      rows.push({
        visualRowIndex: vIdx++,
        leftLineNumber: leftLine,
        rightLineNumber: rightLine,
        chunk: c,
      });
    }

    if (leftCount > 0) curLeft = c.originalEnd + 1;
    if (rightCount > 0) curRight = c.modifiedEnd + 1;
  }

  // Trailing identical lines
  while (curLeft <= leftLineCount || curRight <= rightLineCount) {
    rows.push({
      visualRowIndex: vIdx++,
      leftLineNumber: curLeft <= leftLineCount ? curLeft : null,
      rightLineNumber: curRight <= rightLineCount ? curRight : null,
      chunk: null,
    });
    if (curLeft <= leftLineCount) curLeft++;
    if (curRight <= rightLineCount) curRight++;
  }

  return rows;
}

/**
 * Safely extracts lines from a Monaco model, mock model, or provided text.
 */
function getSourceLines(
  sourceModel: any,
  sourceLinesCovered: number[],
  providedText?: string
): string[] {
  if (sourceLinesCovered.length === 0) return [];
  if (providedText !== undefined && providedText !== null) {
    return providedText.split('\n');
  }
  if (!sourceModel) return [];

  // 1. If getLineContent is available (standard Monaco ITextModel)
  if (typeof sourceModel.getLineContent === 'function') {
    return sourceLinesCovered.map((l) => sourceModel.getLineContent(l));
  }

  // 2. If lines array is available (e.g. FakeModel in test suites)
  if (Array.isArray(sourceModel.lines)) {
    return sourceLinesCovered.map((l) => sourceModel.lines[l - 1] ?? '');
  }

  // 3. If getValueInRange is available (e.g. mock models in diff-copy.test.ts)
  if (typeof sourceModel.getValueInRange === 'function') {
    const minSrc = Math.min(...sourceLinesCovered);
    const maxSrc = Math.max(...sourceLinesCovered);
    const maxCol = typeof sourceModel.getLineMaxColumn === 'function' ? sourceModel.getLineMaxColumn(maxSrc) : 10000;
    const val = sourceModel.getValueInRange({
      startLineNumber: minSrc,
      startColumn: 1,
      endLineNumber: maxSrc,
      endColumn: maxCol,
    });
    if (typeof val === 'string' && val.length > 0) {
      return val.split('\n');
    }
  }

  return [];
}

/**
 * Executes a copy operation based on visual row coordinates.
 * Handles single lines, multi-line blocks, empty space gap deletions, and clean insertions
 * with zero vertical shift and 100% Beyond Compare coordinate parity.
 */
export function executeVisualRangeCopy(
  originalModel: any,
  modifiedModel: any,
  visualRows: VisualRow[],
  startVisualRow: number,
  endVisualRow: number,
  fromSide: 'left' | 'right',
  outRange?: ChunkCopyRange,
  targetEditor?: any,
  providedText?: string,
  sourceEditor?: any,
  diffEditor?: any
): boolean {
  if (!originalModel || !modifiedModel || !visualRows.length) return false;

  const selectedRows = visualRows.filter(
    (r) => r.visualRowIndex >= startVisualRow && r.visualRowIndex <= endVisualRow
  );
  if (!selectedRows.length) return false;

  const targetModel = fromSide === 'left' ? modifiedModel : originalModel;
  const sourceModel = fromSide === 'left' ? originalModel : modifiedModel;
  const targetLineCount = targetModel.getLineCount();

  // 1. Gather lines to put into the target
  const sourceLinesCovered: number[] = [];
  for (const r of selectedRows) {
    const srcLine = fromSide === 'left' ? r.leftLineNumber : r.rightLineNumber;
    if (srcLine !== null && srcLine > 0 && srcLine <= sourceModel.getLineCount()) {
      sourceLinesCovered.push(srcLine);
    }
  }
  const replacementLines = getSourceLines(sourceModel, sourceLinesCovered, providedText);

  // 2. Identify the target lines that are covered by this visual row range
  const targetLinesCovered: number[] = [];
  for (const r of selectedRows) {
    const tgtLine = fromSide === 'left' ? r.rightLineNumber : r.leftLineNumber;
    if (tgtLine !== null && tgtLine > 0 && tgtLine <= targetLineCount) {
      targetLinesCovered.push(tgtLine);
    }
  }

  // Preceding target line if target is an alignment gap (Branch B)
  let insertAfter = 0;
  for (let v = startVisualRow - 1; v >= 1; v--) {
    const prevRow = visualRows.find((r) => r.visualRowIndex === v);
    const tgtLine = fromSide === 'left' ? prevRow?.rightLineNumber : prevRow?.leftLineNumber;
    if (tgtLine !== undefined && tgtLine !== null && tgtLine > 0) {
      insertAfter = tgtLine;
      break;
    }
  }

  // Source anchor line (for collapsing viewzones on source side)
  let sourceAnchor: number | undefined = sourceLinesCovered.length > 0 ? Math.min(...sourceLinesCovered) : undefined;
  if (sourceAnchor === undefined) {
    for (let v = startVisualRow - 1; v >= 1; v--) {
      const prevRow = visualRows.find((r) => r.visualRowIndex === v);
      const srcLine = fromSide === 'left' ? prevRow?.leftLineNumber : prevRow?.rightLineNumber;
      if (srcLine !== undefined && srcLine !== null && srcLine > 0) {
        sourceAnchor = srcLine;
        break;
      }
    }
  }

  const targetAnchor = targetLinesCovered.length > 0 ? Math.min(...targetLinesCovered) : insertAfter;

  // Synchronously resolve diff chunks in Monaco's reactive observable model ONLY when the full chunk is copied.
  // When copying a partial subset of lines (e.g. 1 line out of a 5-line diff block), leave the diff mapping
  // intact so the remaining lines do not flash identical and snap back.
  const matchedChunk = selectedRows.find((r) => r.chunk)?.chunk;
  const chunkOrigCount =
    matchedChunk && matchedChunk.originalEnd >= matchedChunk.originalStart && matchedChunk.originalStart > 0
      ? matchedChunk.originalEnd - matchedChunk.originalStart + 1
      : 0;
  const chunkModCount =
    matchedChunk && matchedChunk.modifiedEnd >= matchedChunk.modifiedStart && matchedChunk.modifiedStart > 0
      ? matchedChunk.modifiedEnd - matchedChunk.modifiedStart + 1
      : 0;
  const chunkTotalRows = Math.max(chunkOrigCount, chunkModCount);
  const isPartialChunkCopy = Boolean(matchedChunk && chunkTotalRows > 1 && selectedRows.length < chunkTotalRows);

  if (!isPartialChunkCopy) {
    if (diffEditor) {
      synchronouslyResolveDiffChunkInMonaco(
        diffEditor,
        matchedChunk,
        targetAnchor,
        fromSide === 'right'
      );
    }

    // Collapse target and source viewzones synchronously before applying edits to guarantee zero visual jump
    if (targetEditor) {
      collapseEditorGapViewZones(targetEditor, targetAnchor);
    }
    if (sourceEditor) {
      collapseEditorGapViewZones(sourceEditor, sourceAnchor);
    }
  }

  // Branch A: Target has existing lines covered by this visual row selection
  if (targetLinesCovered.length > 0) {
    const targetStart = Math.min(...targetLinesCovered);
    const targetEnd = Math.max(...targetLinesCovered);

    // Sub-case A1: Replacement text is empty (user copied an empty space/gap over target lines -> DELETE)
    if (replacementLines.length === 0) {
      if (targetStart === 1 && targetEnd >= targetLineCount) {
        const range = {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: targetLineCount,
          endColumn: targetModel.getLineMaxColumn(targetLineCount),
        };
        targetModel.pushEditOperations([], [{ range, text: '' }], () => null);
        if (outRange) {
          outRange.startLine = 1;
          outRange.endLine = 1;
        }
      } else if (targetStart === 1) {
        const range = {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: targetEnd + 1,
          endColumn: 1,
        };
        targetModel.pushEditOperations([], [{ range, text: '' }], () => null);
        if (outRange) {
          outRange.startLine = 1;
          outRange.endLine = 1;
        }
      } else {
        const prevLine = targetStart - 1;
        const prevCol = targetModel.getLineMaxColumn(prevLine);
        const range = {
          startLineNumber: prevLine,
          startColumn: prevCol,
          endLineNumber: targetEnd,
          endColumn: targetModel.getLineMaxColumn(targetEnd),
        };
        targetModel.pushEditOperations([], [{ range, text: '' }], () => null);
        if (outRange) {
          outRange.startLine = prevLine;
          outRange.endLine = prevLine;
        }
      }
      return true;
    }

    // Sub-case A2: Replace target lines [targetStart..targetEnd] with replacementLines
    const range = {
      startLineNumber: targetStart,
      startColumn: 1,
      endLineNumber: targetEnd,
      endColumn: targetModel.getLineMaxColumn(targetEnd),
    };
    targetModel.pushEditOperations([], [{ range, text: replacementLines.join('\n') }], () => null);
    if (outRange) {
      outRange.startLine = targetStart;
      outRange.endLine = targetStart + replacementLines.length - 1;
    }
    return true;
  }

  // Branch B: Target has NO lines in this visual range (Target is a GAP -> INSERT)
  if (replacementLines.length > 0) {
    // Find preceding target line
    let insertAfter = 0;
    for (let v = startVisualRow - 1; v >= 1; v--) {
      const prevRow = visualRows.find((r) => r.visualRowIndex === v);
      const tgtLine = fromSide === 'left' ? prevRow?.rightLineNumber : prevRow?.leftLineNumber;
      if (tgtLine !== undefined && tgtLine !== null && tgtLine > 0) {
        insertAfter = tgtLine;
        break;
      }
    }

    const content = replacementLines.join('\n');
    if (targetLineCount === 0 || insertAfter === 0) {
      const range = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 };
      const textToPush = targetLineCount > 0 ? content + '\n' : content;
      targetModel.pushEditOperations([], [{ range, text: textToPush }], () => null);
      if (outRange) {
        outRange.startLine = 1;
        outRange.endLine = replacementLines.length;
      }
      return true;
    }

    if (insertAfter >= targetLineCount) {
      const lastLine = targetLineCount;
      const lastCol = targetModel.getLineMaxColumn(lastLine);
      const range = {
        startLineNumber: lastLine,
        startColumn: lastCol,
        endLineNumber: lastLine,
        endColumn: lastCol,
      };
      targetModel.pushEditOperations([], [{ range, text: '\n' + content }], () => null);
      if (outRange) {
        outRange.startLine = lastLine + 1;
        outRange.endLine = lastLine + replacementLines.length;
      }
      return true;
    }

    const insertLine = insertAfter + 1;
    const range = {
      startLineNumber: insertLine,
      startColumn: 1,
      endLineNumber: insertLine,
      endColumn: 1,
    };
    targetModel.pushEditOperations([], [{ range, text: content + '\n' }], () => null);
    if (outRange) {
      outRange.startLine = insertLine;
      outRange.endLine = insertLine + replacementLines.length - 1;
    }
    return true;
  }

  return false;
}

/**
 * Computes the exact target line range corresponding to a selection [sLine..eLine].
 * Follows Beyond Compare's exact coordinate mapping:
 * - Equal lines map 1:1 via mapLineNumber without expanding into adjacent alignment gaps.
 * - Diff chunks with content on both sides map to the chunk's target line range.
 * - Gap chunks are only included if the selection strictly spans ACROSS the gap (sLine <= sStart && eLine > sStart).
 * - Target gap insertions (where target has no lines) insert cleanly without overwriting.
 */
export function computeTargetRangeForSelection(
  chunks: DiffChunk[],
  sLine: number,
  eLine: number,
  fromSide: 'left' | 'right',
  targetLineCount: number
): TargetRangeResult {
  const targetLines: number[] = [];
  let isGapInsert = false;
  let gapInsertAfter = 0;

  for (let line = sLine; line <= eLine; line++) {
    let inChunk = false;
    for (const c of chunks) {
      const sStart = fromSide === 'left' ? c.originalStart : c.modifiedStart;
      const sEnd = fromSide === 'left' ? c.originalEnd : c.modifiedEnd;
      const tStart = fromSide === 'left' ? c.modifiedStart : c.originalStart;
      const tEnd = fromSide === 'left' ? c.modifiedEnd : c.originalEnd;

      const sCount = (sStart > 0 && sEnd >= sStart) ? (sEnd - sStart + 1) : 0;
      const tCount = (tStart > 0 && tEnd >= tStart) ? (tEnd - tStart + 1) : 0;

      if (sCount > 0 && line >= sStart && line <= sEnd) {
        inChunk = true;
        if (tCount > 0) {
          for (let tl = tStart; tl <= tEnd; tl++) {
            targetLines.push(tl);
          }
        } else {
          isGapInsert = true;
          gapInsertAfter = tStart;
        }
        break;
      }
    }

    if (!inChunk) {
      const mapped = mapLineNumber(chunks, line, fromSide);
      if (mapped > 0) {
        targetLines.push(mapped);
      }
    }
  }

  // Check if selection strictly spans across any gap chunk (sLine <= sStart && eLine > sStart)
  for (const c of chunks) {
    const sStart = fromSide === 'left' ? c.originalStart : c.modifiedStart;
    const sEnd = fromSide === 'left' ? c.originalEnd : c.modifiedEnd;
    const tStart = fromSide === 'left' ? c.modifiedStart : c.originalStart;
    const tEnd = fromSide === 'left' ? c.modifiedEnd : c.originalEnd;

    const sCount = (sStart > 0 && sEnd >= sStart) ? (sEnd - sStart + 1) : 0;
    const tCount = (tStart > 0 && tEnd >= tStart) ? (tEnd - tStart + 1) : 0;

    if (sCount === 0 && sLine <= sStart && eLine > sStart) {
      if (tCount > 0) {
        for (let tl = tStart; tl <= tEnd; tl++) {
          targetLines.push(tl);
        }
      }
    }
  }

  if (targetLines.length > 0) {
    const replaceStart = Math.min(...targetLines);
    const replaceEnd = Math.max(...targetLines);
    return {
      isGapInsert: false,
      insertAfterLine: 0,
      replaceStart,
      replaceEnd,
    };
  }

  return {
    isGapInsert: isGapInsert || targetLines.length === 0,
    insertAfterLine: Math.min(targetLineCount, Math.max(0, gapInsertAfter)),
    replaceStart: 0,
    replaceEnd: 0,
  };
}

export function executeSelectedLinesCopyL2R(
  originalModel: any,
  modifiedModel: any,
  selection: {
    startLine: number;
    endLine: number;
    text?: string;
    isGapOnly?: boolean;
    gapAfterLine?: number;
    startVisualRow?: number;
    endVisualRow?: number;
  },
  chunk?: DiffChunk | null,
  outRange?: ChunkCopyRange,
  targetEditor?: any,
  allChunks?: DiffChunk[],
  sourceEditor?: any,
  diffEditor?: any
): boolean {
  if (!originalModel || !modifiedModel) return false;

  const leftLineCount = originalModel.getLineCount();
  const rightLineCount = modifiedModel.getLineCount();
  const chunks = allChunks && allChunks.length ? allChunks : (chunk ? [chunk] : []);

  const visualRows = buildVisualRowMap(leftLineCount, rightLineCount, chunks);

  // If explicit visual row range is supplied
  if (selection.startVisualRow && selection.endVisualRow) {
    return executeVisualRangeCopy(
      originalModel,
      modifiedModel,
      visualRows,
      selection.startVisualRow,
      selection.endVisualRow,
      'left',
      outRange,
      targetEditor,
      selection.text,
      sourceEditor,
      diffEditor
    );
  }

  // If selection represents an empty gap on the left
  if (selection.isGapOnly) {
    const gapRow = visualRows.find(
      (r) =>
        r.leftLineNumber === null &&
        (r.chunk?.id === chunk?.id || (chunk && r.rightLineNumber === chunk.modifiedStart))
    );
    if (gapRow) {
      return executeVisualRangeCopy(
        originalModel,
        modifiedModel,
        visualRows,
        gapRow.visualRowIndex,
        gapRow.visualRowIndex,
        'left',
        outRange,
        targetEditor,
        selection.text,
        sourceEditor,
        diffEditor
      );
    }
    return executeChunkCopyL2R(originalModel, modifiedModel, chunk!, outRange, targetEditor, sourceEditor, diffEditor);
  }

  // Map physical left selection lines to visual rows
  const sLine = Math.max(1, Math.min(selection.startLine, leftLineCount));
  const eLine = Math.max(sLine, Math.min(selection.endLine, leftLineCount));

  const matchingRows = visualRows.filter(
    (r) => r.leftLineNumber !== null && r.leftLineNumber >= sLine && r.leftLineNumber <= eLine
  );

  if (matchingRows.length > 0) {
    const startVisualRow = matchingRows[0].visualRowIndex;
    const endVisualRow = matchingRows[matchingRows.length - 1].visualRowIndex;
    return executeVisualRangeCopy(
      originalModel,
      modifiedModel,
      visualRows,
      startVisualRow,
      endVisualRow,
      'left',
      outRange,
      targetEditor,
      selection.text,
      sourceEditor,
      diffEditor
    );
  }

  const lineCount = eLine - sLine + 1;
  const selectedText = originalModel.getValueInRange({
    startLineNumber: sLine,
    startColumn: 1,
    endLineNumber: eLine,
    endColumn: originalModel.getLineMaxColumn(eLine),
  });

  const targetInfo = computeTargetRangeForSelection(chunks, sLine, eLine, 'left', rightLineCount);

  if (diffEditor) {
    synchronouslyResolveDiffChunkInMonaco(
      diffEditor,
      chunk,
      targetInfo.isGapInsert ? targetInfo.insertAfterLine : targetInfo.replaceStart,
      false
    );
  }

  if (targetEditor) {
    collapseEditorGapViewZones(
      targetEditor,
      targetInfo.isGapInsert ? targetInfo.insertAfterLine : targetInfo.replaceStart - 1
    );
  }
  if (sourceEditor) {
    collapseEditorGapViewZones(sourceEditor, sLine);
  }

  // Branch 1: Target has existing lines inside this mapped range -> REPLACE
  if (!targetInfo.isGapInsert && targetInfo.replaceStart > 0 && rightLineCount > 0) {
    const replaceStart = Math.max(1, Math.min(rightLineCount, targetInfo.replaceStart));
    const replaceEnd = Math.max(replaceStart, Math.min(rightLineCount, targetInfo.replaceEnd));
    const range = {
      startLineNumber: replaceStart,
      startColumn: 1,
      endLineNumber: replaceEnd,
      endColumn: modifiedModel.getLineMaxColumn(replaceEnd),
    };
    modifiedModel.pushEditOperations([], [{ range, text: selectedText }], () => null);
    if (outRange) {
      outRange.startLine = replaceStart;
      outRange.endLine = replaceStart + lineCount - 1;
    }
    return true;
  }

  // Branch 2: Target side has a GAP -> INSERT
  const insertAfter = targetInfo.insertAfterLine;
  if (rightLineCount === 0 || insertAfter === 0) {
    const range = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 };
    const content = rightLineCount > 0 ? selectedText + '\n' : selectedText;
    modifiedModel.pushEditOperations([], [{ range, text: content }], () => null);
    if (outRange) {
      outRange.startLine = 1;
      outRange.endLine = lineCount;
    }
    return true;
  }

  if (insertAfter >= rightLineCount) {
    const lastLine = rightLineCount;
    const lastCol = modifiedModel.getLineMaxColumn(lastLine);
    const range = {
      startLineNumber: lastLine,
      startColumn: lastCol,
      endLineNumber: lastLine,
      endColumn: lastCol,
    };
    modifiedModel.pushEditOperations([], [{ range, text: '\n' + selectedText }], () => null);
    if (outRange) {
      outRange.startLine = lastLine + 1;
      outRange.endLine = lastLine + lineCount;
    }
    return true;
  }

  const insertLine = insertAfter + 1;
  const range = {
    startLineNumber: insertLine,
    startColumn: 1,
    endLineNumber: insertLine,
    endColumn: 1,
  };
  modifiedModel.pushEditOperations([], [{ range, text: selectedText + '\n' }], () => null);
  if (outRange) {
    outRange.startLine = insertLine;
    outRange.endLine = insertLine + lineCount - 1;
  }
  return true;
}

export function executeSelectedLinesCopyR2L(
  originalModel: any,
  modifiedModel: any,
  selection: {
    startLine: number;
    endLine: number;
    text?: string;
    isGapOnly?: boolean;
    gapAfterLine?: number;
    startVisualRow?: number;
    endVisualRow?: number;
  },
  chunk?: DiffChunk | null,
  outRange?: ChunkCopyRange,
  targetEditor?: any,
  allChunks?: DiffChunk[],
  sourceEditor?: any,
  diffEditor?: any
): boolean {
  if (!originalModel || !modifiedModel) return false;

  const leftLineCount = originalModel.getLineCount();
  const rightLineCount = modifiedModel.getLineCount();
  const chunks = allChunks && allChunks.length ? allChunks : (chunk ? [chunk] : []);

  const visualRows = buildVisualRowMap(leftLineCount, rightLineCount, chunks);

  // If explicit visual row range is supplied
  if (selection.startVisualRow && selection.endVisualRow) {
    return executeVisualRangeCopy(
      originalModel,
      modifiedModel,
      visualRows,
      selection.startVisualRow,
      selection.endVisualRow,
      'right',
      outRange,
      targetEditor,
      selection.text,
      sourceEditor,
      diffEditor
    );
  }

  // If selection represents an empty gap on the right
  if (selection.isGapOnly) {
    const gapRow = visualRows.find(
      (r) =>
        r.rightLineNumber === null &&
        (r.chunk?.id === chunk?.id || (chunk && r.leftLineNumber === chunk.originalStart))
    );
    if (gapRow) {
      return executeVisualRangeCopy(
        originalModel,
        modifiedModel,
        visualRows,
        gapRow.visualRowIndex,
        gapRow.visualRowIndex,
        'right',
        outRange,
        targetEditor,
        selection.text,
        sourceEditor,
        diffEditor
      );
    }
    return executeChunkCopyR2L(originalModel, modifiedModel, chunk!, outRange, targetEditor, sourceEditor, diffEditor);
  }

  // Map physical right selection lines to visual rows
  const sLine = Math.max(1, Math.min(selection.startLine, rightLineCount));
  const eLine = Math.max(sLine, Math.min(selection.endLine, rightLineCount));

  const matchingRows = visualRows.filter(
    (r) => r.rightLineNumber !== null && r.rightLineNumber >= sLine && r.rightLineNumber <= eLine
  );

  if (matchingRows.length > 0) {
    const startVisualRow = matchingRows[0].visualRowIndex;
    const endVisualRow = matchingRows[matchingRows.length - 1].visualRowIndex;
    return executeVisualRangeCopy(
      originalModel,
      modifiedModel,
      visualRows,
      startVisualRow,
      endVisualRow,
      'right',
      outRange,
      targetEditor,
      selection.text,
      sourceEditor,
      diffEditor
    );
  }

  const lineCount = eLine - sLine + 1;
  const selectedText = modifiedModel.getValueInRange({
    startLineNumber: sLine,
    startColumn: 1,
    endLineNumber: eLine,
    endColumn: modifiedModel.getLineMaxColumn(eLine),
  });

  const targetInfo = computeTargetRangeForSelection(chunks, sLine, eLine, 'right', leftLineCount);

  if (diffEditor) {
    synchronouslyResolveDiffChunkInMonaco(
      diffEditor,
      chunk,
      targetInfo.isGapInsert ? targetInfo.insertAfterLine : targetInfo.replaceStart,
      true
    );
  }

  if (targetEditor) {
    collapseEditorGapViewZones(
      targetEditor,
      targetInfo.isGapInsert ? targetInfo.insertAfterLine : targetInfo.replaceStart - 1
    );
  }
  if (sourceEditor) {
    collapseEditorGapViewZones(sourceEditor, sLine);
  }

  // Branch 1: Target has existing lines inside this mapped range -> REPLACE
  if (!targetInfo.isGapInsert && targetInfo.replaceStart > 0 && leftLineCount > 0) {
    const replaceStart = Math.max(1, Math.min(leftLineCount, targetInfo.replaceStart));
    const replaceEnd = Math.max(replaceStart, Math.min(leftLineCount, targetInfo.replaceEnd));
    const range = {
      startLineNumber: replaceStart,
      startColumn: 1,
      endLineNumber: replaceEnd,
      endColumn: originalModel.getLineMaxColumn(replaceEnd),
    };
    originalModel.pushEditOperations([], [{ range, text: selectedText }], () => null);
    if (outRange) {
      outRange.startLine = replaceStart;
      outRange.endLine = replaceStart + lineCount - 1;
    }
    return true;
  }

  // Branch 2: Target side has a GAP -> INSERT
  const insertAfter = targetInfo.insertAfterLine;
  if (leftLineCount === 0 || insertAfter === 0) {
    const range = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 };
    const content = leftLineCount > 0 ? selectedText + '\n' : selectedText;
    originalModel.pushEditOperations([], [{ range, text: content }], () => null);
    if (outRange) {
      outRange.startLine = 1;
      outRange.endLine = lineCount;
    }
    return true;
  }

  if (insertAfter >= leftLineCount) {
    const lastLine = leftLineCount;
    const lastCol = originalModel.getLineMaxColumn(lastLine);
    const range = {
      startLineNumber: lastLine,
      startColumn: lastCol,
      endLineNumber: lastLine,
      endColumn: lastCol,
    };
    originalModel.pushEditOperations([], [{ range, text: '\n' + selectedText }], () => null);
    if (outRange) {
      outRange.startLine = lastLine + 1;
      outRange.endLine = lastLine + lineCount;
    }
    return true;
  }

  const insertLine = insertAfter + 1;
  const range = {
    startLineNumber: insertLine,
    startColumn: 1,
    endLineNumber: insertLine,
    endColumn: 1,
  };
  originalModel.pushEditOperations([], [{ range, text: selectedText + '\n' }], () => null);
  if (outRange) {
    outRange.startLine = insertLine;
    outRange.endLine = insertLine + lineCount - 1;
  }
  return true;
}

/**
 * Builds instant Beyond Compare filtered text views ('diffs' or 'same') in O(N) without
 * overloading Monaco's DOM with hundreds of setHiddenAreas() / view-zone recalculations.
 */
export function buildFilteredDiffText(
  leftText: string,
  rightText: string,
  chunks: DiffChunk[],
  mode: 'diffs' | 'same'
): { left: string; right: string; filteredCount: number } {
  const leftLines = leftText.split('\n');
  const rightLines = rightText.split('\n');
  const sortedChunks = [...chunks].sort((a, b) => {
    const aStart = a.originalStart > 0 ? a.originalStart : a.modifiedStart;
    const bStart = b.originalStart > 0 ? b.originalStart : b.modifiedStart;
    return aStart - bStart;
  });

  if (sortedChunks.length === 0) {
    return mode === 'diffs'
      ? { left: '', right: '', filteredCount: Math.max(leftLines.length, rightLines.length) }
      : { left: leftText, right: rightText, filteredCount: 0 };
  }

  const outLeft: string[] = [];
  const outRight: string[] = [];
  let filteredCount = 0;
  let lCursor = 1;
  let rCursor = 1;

  for (const chunk of sortedChunks) {
    const lStart = chunk.originalEnd > 0 ? chunk.originalStart : chunk.originalStart + 1;
    const lEnd = chunk.originalEnd > 0 ? chunk.originalEnd : chunk.originalStart;
    const rStart = chunk.modifiedEnd > 0 ? chunk.modifiedStart : chunk.modifiedStart + 1;
    const rEnd = chunk.modifiedEnd > 0 ? chunk.modifiedEnd : chunk.modifiedStart;

    const sameLeftCount = Math.max(0, lStart - lCursor);
    const sameRightCount = Math.max(0, rStart - rCursor);
    const sameCount = Math.min(sameLeftCount, sameRightCount);

    if (mode === 'same') {
      for (let i = 0; i < sameCount; i++) {
        outLeft.push(leftLines[lCursor + i - 1] ?? '');
        outRight.push(rightLines[rCursor + i - 1] ?? '');
      }
      const lDiffCount = chunk.originalEnd > 0 ? chunk.originalEnd - chunk.originalStart + 1 : 0;
      const rDiffCount = chunk.modifiedEnd > 0 ? chunk.modifiedEnd - chunk.modifiedStart + 1 : 0;
      const diffSpan = Math.max(lDiffCount, rDiffCount);
      if (diffSpan > 0) {
        filteredCount += diffSpan;
        const marker = `<!-- ── ${diffSpan} FILTERED DIFF LINE${diffSpan === 1 ? '' : 'S'} ── -->`;
        outLeft.push(marker);
        outRight.push(marker);
      }
    } else {
      if (sameCount > 0) {
        filteredCount += sameCount;
        const marker = `<!-- ── ${sameCount} FILTERED LINE${sameCount === 1 ? '' : 'S'} ── -->`;
        outLeft.push(marker);
        outRight.push(marker);
      }
      if (chunk.originalEnd > 0) {
        for (let l = chunk.originalStart; l <= chunk.originalEnd; l++) {
          outLeft.push(leftLines[l - 1] ?? '');
        }
      }
      if (chunk.modifiedEnd > 0) {
        for (let r = chunk.modifiedStart; r <= chunk.modifiedEnd; r++) {
          outRight.push(rightLines[r - 1] ?? '');
        }
      }
    }

    lCursor = Math.max(lCursor, lEnd + 1);
    rCursor = Math.max(rCursor, rEnd + 1);
  }

  // Trailing identical lines
  const tailLeft = Math.max(0, leftLines.length - lCursor + 1);
  const tailRight = Math.max(0, rightLines.length - rCursor + 1);
  const tailCount = Math.min(tailLeft, tailRight);

  if (mode === 'same') {
    for (let i = 0; i < tailCount; i++) {
      outLeft.push(leftLines[lCursor + i - 1] ?? '');
      outRight.push(rightLines[rCursor + i - 1] ?? '');
    }
  } else if (tailCount > 0) {
    filteredCount += tailCount;
    const marker = `<!-- ── ${tailCount} FILTERED LINE${tailCount === 1 ? '' : 'S'} ── -->`;
    outLeft.push(marker);
    outRight.push(marker);
  }

  return {
    left: outLeft.join('\n'),
    right: outRight.join('\n'),
    filteredCount,
  };
}

