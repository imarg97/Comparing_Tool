import React from 'react';
import { ArrowRight, ArrowLeft } from 'lucide-react';

interface LineDetailInspectorProps {
  leftLineNumber: number | null;
  rightLineNumber: number | null;
  leftText: string;
  rightText: string;
  onCopyLeftToRight?: () => void;
  onCopyRightToLeft?: () => void;
  theme?: 'dark' | 'light';
}

/**
 * Computes common prefix and suffix to highlight the differing character slice
 */
function highlightCharDiff(strA: string, strB: string) {
  if (strA === strB) {
    return { prefix: strA, diff: '', suffix: '' };
  }

  let start = 0;
  while (start < strA.length && start < strB.length && strA[start] === strB[start]) {
    start++;
  }

  let endA = strA.length - 1;
  let endB = strB.length - 1;
  while (endA >= start && endB >= start && strA[endA] === strB[endB]) {
    endA--;
    endB--;
  }

  const prefix = strA.slice(0, start);
  const diff = strA.slice(start, endA + 1);
  const suffix = strA.slice(endA + 1);

  return { prefix, diff, suffix };
}

export const LineDetailInspector: React.FC<LineDetailInspectorProps> = ({
  leftLineNumber,
  rightLineNumber,
  leftText,
  rightText,
  onCopyLeftToRight,
  onCopyRightToLeft,
  theme: _theme = 'light',
}) => {
  const leftDiff = highlightCharDiff(leftText, rightText);
  const rightDiff = highlightCharDiff(rightText, leftText);
  const hasDifference = leftText !== rightText;

  return (
    <div className="h-[74px] border-t border-[#c0c0c0] dark:border-neutral-800 bg-[#f8f8f8] dark:bg-[#080808] flex flex-col flex-shrink-0 select-text font-mono text-[11px] overflow-hidden">
      {/* Top Header Label */}
      <div className="h-4 bg-[#eaeaea] dark:bg-[#121212] px-2 flex items-center justify-between text-[10px] text-neutral-600 dark:text-neutral-400 border-b border-[#d8d8d8] dark:border-neutral-800 select-none flex-shrink-0">
        <span className="font-sans font-semibold uppercase tracking-wider text-[9px]">
          Line Inspection
        </span>
        <span className="text-[10px]">
          {hasDifference ? (
            <span className="text-red-600 dark:text-red-400 font-sans font-medium">Difference at cursor (scroll horizontally for long lines)</span>
          ) : (
            <span className="text-emerald-600 dark:text-emerald-400 font-sans font-medium">Lines identical</span>
          )}
        </span>
      </div>

      {/* Stacked Vertical Comparison Rows (Beyond Compare 4 Style: 1:1 vertical character alignment + shared horizontal scroll) */}
      <div className="flex-1 flex flex-col min-h-0 overflow-x-auto overflow-y-hidden diffx-thin-scrollbar">
        {/* Top Row: Left Side Line */}
        <div
          className={`flex-1 flex items-center px-2 min-w-max border-b border-[#e5e5e5] dark:border-neutral-800 ${
            hasDifference ? 'bg-[#fdecec] dark:bg-[#2b1215]' : 'bg-white dark:bg-black'
          }`}
        >
          <button
            onClick={onCopyLeftToRight}
            disabled={!hasDifference || !onCopyLeftToRight}
            title="Copy line from Left to Right (Alt+Right)"
            className="mr-1.5 p-0.5 rounded bg-white dark:bg-neutral-900 hover:bg-blue-50 dark:hover:bg-blue-950 text-blue-600 dark:text-blue-400 border border-neutral-300 dark:border-neutral-700 disabled:opacity-30 disabled:pointer-events-none transition flex-shrink-0"
          >
            <ArrowRight className="w-3 h-3" />
          </button>
          <span className="text-[10px] font-sans font-bold text-neutral-500 dark:text-neutral-400 mr-2 w-8 text-right select-none flex-shrink-0">
            {leftLineNumber !== null ? `${leftLineNumber}:` : '-:'}
          </span>
          <div className="whitespace-pre font-mono font-bold text-xs text-black dark:text-white pr-4">
            {leftDiff.prefix && <span>{leftDiff.prefix}</span>}
            {leftDiff.diff && (
              <span className="text-[#dc2626] dark:text-[#ff5c5c] font-bold">
                {leftDiff.diff}
              </span>
            )}
            {leftDiff.suffix && <span>{leftDiff.suffix}</span>}
            {!leftText && <span className="text-neutral-400 font-normal select-none">&lt;empty&gt;</span>}
          </div>
        </div>

        {/* Bottom Row: Right Side Line */}
        <div
          className={`flex-1 flex items-center px-2 min-w-max ${
            hasDifference ? 'bg-[#fdecec] dark:bg-[#2b1215]' : 'bg-white dark:bg-black'
          }`}
        >
          <button
            onClick={onCopyRightToLeft}
            disabled={!hasDifference || !onCopyRightToLeft}
            title="Copy line from Right to Left (Alt+Left)"
            className="mr-1.5 p-0.5 rounded bg-white dark:bg-neutral-900 hover:bg-purple-50 dark:hover:bg-purple-950 text-purple-600 dark:text-purple-400 border border-neutral-300 dark:border-neutral-700 disabled:opacity-30 disabled:pointer-events-none transition flex-shrink-0"
          >
            <ArrowLeft className="w-3 h-3" />
          </button>
          <span className="text-[10px] font-sans font-bold text-neutral-500 dark:text-neutral-400 mr-2 w-8 text-right select-none flex-shrink-0">
            {rightLineNumber !== null ? `${rightLineNumber}:` : '-:'}
          </span>
          <div className="whitespace-pre font-mono font-bold text-xs text-black dark:text-white pr-4">
            {rightDiff.prefix && <span>{rightDiff.prefix}</span>}
            {rightDiff.diff && (
              <span className="text-[#dc2626] dark:text-[#ff5c5c] font-bold">
                {rightDiff.diff}
              </span>
            )}
            {rightDiff.suffix && <span>{rightDiff.suffix}</span>}
            {!rightText && <span className="text-neutral-400 font-normal select-none">&lt;empty&gt;</span>}
          </div>
        </div>
      </div>
    </div>
  );
};
