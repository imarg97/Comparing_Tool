import * as YAML from 'yaml';
import { formatUnstructuredXml } from './xml.js';

export type CheckerMode = 'yaml' | 'json' | 'xml';

export interface SyntaxIssue {
  line: number;
  column: number;
  message: string;
  severity: 'error' | 'warning';
  code?: string;
  snippet?: string;
}

export interface SyntaxStats {
  lines: number;
  characters: number;
  bytes: number;
  documentCount?: number;
  topLevelKeys?: number;
}

export interface SyntaxValidationResult {
  valid: boolean;
  isEmpty: boolean;
  mode: CheckerMode;
  errors: SyntaxIssue[];
  warnings: SyntaxIssue[];
  stats: SyntaxStats;
}

export interface FormatSyntaxResult {
  ok: boolean;
  formatted?: string;
  error?: string;
}

/** Convert a 0-based character offset in `text` to 1-based `{ line, column }`. */
export function offsetToLineColumn(text: string, offset: number): { line: number; column: number } {
  const safeOffset = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < safeOffset; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lastNewline = i;
    }
  }
  return { line, column: safeOffset - lastNewline };
}

/** Build a yamlchecker.com-style code snippet with line numbers and a `---^` caret pointer. */
export function buildCodeSnippet(text: string, line: number, column: number): string {
  const lines = text.split(/\r\n|\r|\n/);
  const targetIdx = Math.max(0, Math.min(line - 1, lines.length - 1));
  const startIdx = Math.max(0, targetIdx - 3);
  const endIdx = Math.min(lines.length - 1, targetIdx + 2);
  const gutterWidth = String(endIdx + 1).length;

  const out: string[] = [];
  for (let idx = startIdx; idx <= endIdx; idx++) {
    const numStr = String(idx + 1).padStart(gutterWidth, ' ');
    out.push(`${numStr} | ${lines[idx]}`);
    if (idx === targetIdx) {
      const colOffset = Math.max(0, column - 1);
      const dashes = '-'.repeat(gutterWidth + 3 + colOffset);
      out.push(`${dashes}^`);
    }
  }
  return out.join('\n');
}

function computeStats(text: string, extra?: Partial<SyntaxStats>): SyntaxStats {
  const lines = text.length === 0 ? 0 : text.split(/\r\n|\r|\n/).length;
  const bytes = new TextEncoder().encode(text).length;
  return {
    lines,
    characters: text.length,
    bytes,
    ...extra,
  };
}

function countYamlTopLevelKeys(doc: YAML.Document.Parsed): number | undefined {
  if (!doc.contents) return 0;
  if (YAML.isMap(doc.contents)) {
    return doc.contents.items.length;
  }
  if (YAML.isSeq(doc.contents)) {
    return doc.contents.items.length;
  }
  return undefined;
}

export function validateYamlSyntax(text: string): SyntaxValidationResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      valid: true,
      isEmpty: true,
      mode: 'yaml',
      errors: [],
      warnings: [],
      stats: computeStats(text, { documentCount: 0 }),
    };
  }

  const errors: SyntaxIssue[] = [];
  const warnings: SyntaxIssue[] = [];

  const docs = YAML.parseAllDocuments(text, {
    prettyErrors: true,
    strict: false,
  });

  let topLevelKeys: number | undefined;

  const rawLines = text.split(/\r\n|\r|\n/);

  for (const doc of docs) {
    for (const err of doc.errors) {
      const pos = err.linePos?.[0];
      let errLine = pos?.line ?? 1;
      let errCol = pos?.col ?? 1;

      // yaml v2 often anchors BAD_INDENT on a preceding `#` comment or blank line;
      // advance to the actual non-comment code line for accurate highlighting.
      if (err.code === 'BAD_INDENT') {
        let probe = errLine - 1;
        while (probe < rawLines.length) {
          const t = rawLines[probe].trim();
          if (t && !t.startsWith('#')) {
            errLine = probe + 1;
            const firstChar = rawLines[probe].search(/\S/);
            errCol = firstChar >= 0 ? firstChar + 1 : 1;
            break;
          }
          probe++;
        }
      }

      if (!errors.some((e) => e.line === errLine)) {
        errors.push({
          line: errLine,
          column: errCol,
          message: `${err.message.split('\n')[0].trim()} (${errLine}:${errCol})`,
          severity: 'error',
          code: err.code,
          snippet: buildCodeSnippet(text, errLine, errCol),
        });
      }
    }
    for (const warn of doc.warnings) {
      const pos = warn.linePos?.[0];
      warnings.push({
        line: pos?.line ?? 1,
        column: pos?.col ?? 1,
        message: warn.message.split('\n')[0].trim(),
        severity: 'warning',
        code: warn.code,
      });
    }
    if (topLevelKeys === undefined) {
      topLevelKeys = countYamlTopLevelKeys(doc);
    }
  }

  // Flag leading tab indentation if not already reported as an error on that line
  const errorLines = new Set(errors.map((e) => e.line));
  rawLines.forEach((rawLine, idx) => {
    const lineNum = idx + 1;
    if (/^\t+/.test(rawLine) && !errorLines.has(lineNum)) {
      errors.push({
        line: lineNum,
        column: 1,
        message: 'Tab characters cannot be used for indentation in YAML; use spaces instead.',
        severity: 'error',
        code: 'TAB_INDENT',
        snippet: buildCodeSnippet(text, lineNum, 1),
      });
    }
  });

  return {
    valid: errors.length === 0,
    isEmpty: false,
    mode: 'yaml',
    errors,
    warnings,
    stats: computeStats(text, {
      documentCount: docs.length,
      topLevelKeys,
    }),
  };
}

/** Lightweight recursive-descent JSON locator used when V8 omits offset in SyntaxError. */
function findJsonErrorLineColumn(text: string): { line: number; column: number } {
  let i = 0;
  const n = text.length;
  const skipWs = () => {
    while (i < n && /\s/.test(text[i])) i++;
  };
  const parseValue = (): boolean => {
    skipWs();
    if (i >= n) return false;
    const ch = text[i];
    if (ch === '{') return parseObject();
    if (ch === '[') return parseArray();
    if (ch === '"') return parseString();
    if (ch === 't' && text.startsWith('true', i)) { i += 4; return true; }
    if (ch === 'f' && text.startsWith('false', i)) { i += 5; return true; }
    if (ch === 'n' && text.startsWith('null', i)) { i += 4; return true; }
    const numMatch = text.slice(i).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (numMatch) { i += numMatch[0].length; return true; }
    return false;
  };
  const parseString = (): boolean => {
    if (text[i] !== '"') return false;
    i++;
    while (i < n) {
      const ch = text[i++];
      if (ch === '\\') { if (i >= n) return false; i++; }
      else if (ch === '"') return true;
      else if (ch.charCodeAt(0) < 0x20) return false;
    }
    return false;
  };
  const parseObject = (): boolean => {
    i++; // '{'
    skipWs();
    if (text[i] === '}') { i++; return true; }
    while (i < n) {
      skipWs();
      if (!parseString()) return false;
      skipWs();
      if (text[i] !== ':') return false;
      i++;
      if (!parseValue()) return false;
      skipWs();
      if (text[i] === '}') { i++; return true; }
      if (text[i] !== ',') return false;
      i++;
    }
    return false;
  };
  const parseArray = (): boolean => {
    i++; // '['
    skipWs();
    if (text[i] === ']') { i++; return true; }
    while (i < n) {
      if (!parseValue()) return false;
      skipWs();
      if (text[i] === ']') { i++; return true; }
      if (text[i] !== ',') return false;
      i++;
    }
    return false;
  };

  parseValue();
  skipWs();
  return offsetToLineColumn(text, i);
}

export function validateJsonSyntax(text: string): SyntaxValidationResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      valid: true,
      isEmpty: true,
      mode: 'json',
      errors: [],
      warnings: [],
      stats: computeStats(text),
    };
  }

  try {
    const parsed = JSON.parse(text);
    const topLevelKeys =
      parsed && typeof parsed === 'object'
        ? Array.isArray(parsed)
          ? parsed.length
          : Object.keys(parsed).length
        : undefined;
    return {
      valid: true,
      isEmpty: false,
      mode: 'json',
      errors: [],
      warnings: [],
      stats: computeStats(text, { documentCount: 1, topLevelKeys }),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    let line = 1;
    let column = 1;

    const lineColMatch = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
    if (lineColMatch) {
      line = Number(lineColMatch[1]);
      column = Number(lineColMatch[2]);
    } else {
      const posMatch = msg.match(/at position\s+(\d+)/i);
      if (posMatch) {
        const coords = offsetToLineColumn(text, Number(posMatch[1]));
        line = coords.line;
        column = coords.column;
      } else {
        const coords = findJsonErrorLineColumn(text);
        line = coords.line;
        column = coords.column;
      }
    }

    return {
      valid: false,
      isEmpty: false,
      mode: 'json',
      errors: [
        {
          line,
          column,
          message: msg,
          severity: 'error',
          code: 'JSON_SYNTAX_ERROR',
          snippet: buildCodeSnippet(text, line, column),
        },
      ],
      warnings: [],
      stats: computeStats(text),
    };
  }
}

export function validateXmlSyntax(text: string): SyntaxValidationResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      valid: true,
      isEmpty: true,
      mode: 'xml',
      errors: [],
      warnings: [],
      stats: computeStats(text),
    };
  }

  const errors: SyntaxIssue[] = [];
  const warnings: SyntaxIssue[] = [];
  const stack: Array<{ tag: string; line: number; column: number }> = [];
  let rootCount = 0;

  let i = 0;
  const len = text.length;

  while (i < len) {
    if (text[i] !== '<') {
      if (stack.length === 0 && !/\s/.test(text[i])) {
        const pos = offsetToLineColumn(text, i);
        errors.push({
          line: pos.line,
          column: pos.column,
          message: 'Unexpected text outside root XML element.',
          severity: 'error',
          code: 'XML_OUTSIDE_ROOT',
        });
        break;
      }
      i++;
      continue;
    }

    const startPos = offsetToLineColumn(text, i);

    // Comment <!-- ... -->
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4);
      if (end === -1) {
        errors.push({
          line: startPos.line,
          column: startPos.column,
          message: 'Unclosed XML comment (missing "-->").',
          severity: 'error',
          code: 'XML_UNCLOSED_COMMENT',
        });
        break;
      }
      i = end + 3;
      continue;
    }

    // CDATA <![CDATA[ ... ]]>
    if (text.startsWith('<![CDATA[', i)) {
      const end = text.indexOf(']]>', i + 9);
      if (end === -1) {
        errors.push({
          line: startPos.line,
          column: startPos.column,
          message: 'Unclosed CDATA section (missing "]]>").',
          severity: 'error',
          code: 'XML_UNCLOSED_CDATA',
        });
        break;
      }
      i = end + 3;
      continue;
    }

    // Processing instruction <?...?>
    if (text.startsWith('<?', i)) {
      const end = text.indexOf('?>', i + 2);
      if (end === -1) {
        errors.push({
          line: startPos.line,
          column: startPos.column,
          message: 'Unclosed processing instruction (missing "?>").',
          severity: 'error',
          code: 'XML_UNCLOSED_PI',
        });
        break;
      }
      i = end + 2;
      continue;
    }

    // DOCTYPE / declaration <!...>
    if (text.startsWith('<!', i)) {
      const end = text.indexOf('>', i + 2);
      if (end === -1) {
        errors.push({
          line: startPos.line,
          column: startPos.column,
          message: 'Unclosed XML declaration (missing ">").',
          severity: 'error',
          code: 'XML_UNCLOSED_DECL',
        });
        break;
      }
      i = end + 1;
      continue;
    }

    // Find matching '>' outside quotes
    let j = i + 1;
    let quote: string | null = null;
    while (j < len) {
      const ch = text[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else {
        if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '>') {
          break;
        } else if (ch === '<') {
          const nestedPos = offsetToLineColumn(text, j);
          errors.push({
            line: nestedPos.line,
            column: nestedPos.column,
            message: 'Unexpected "<" inside XML tag; missing closing ">".',
            severity: 'error',
            code: 'XML_UNCLOSED_TAG',
          });
          break;
        }
      }
      j++;
    }

    if (j >= len) {
      errors.push({
        line: startPos.line,
        column: startPos.column,
        message: quote
          ? `Unclosed attribute quote (${quote}) in XML tag.`
          : 'Unclosed XML tag (missing ">").',
        severity: 'error',
        code: 'XML_UNCLOSED_TAG',
      });
      break;
    }

    if (text[j] !== '>') {
      // Stopped early due to nested '<'
      i = j;
      continue;
    }

    const rawTag = text.slice(i + 1, j).trim();
    if (!rawTag) {
      errors.push({
        line: startPos.line,
        column: startPos.column,
        message: 'Empty XML tag "<>".',
        severity: 'error',
        code: 'XML_EMPTY_TAG',
      });
      i = j + 1;
      continue;
    }

    if (rawTag.startsWith('/')) {
      const closeName = rawTag.slice(1).trim().split(/\s+/)[0];
      if (stack.length === 0) {
        errors.push({
          line: startPos.line,
          column: startPos.column,
          message: `Unexpected closing tag </${closeName}> with no matching opening tag.`,
          severity: 'error',
          code: 'XML_UNEXPECTED_CLOSE',
        });
      } else {
        const top = stack[stack.length - 1];
        if (top.tag !== closeName) {
          errors.push({
            line: startPos.line,
            column: startPos.column,
            message: `Mismatched closing tag </${closeName}>; expected </${top.tag}> (opened at line ${top.line}).`,
            severity: 'error',
            code: 'XML_TAG_MISMATCH',
          });
        } else {
          stack.pop();
        }
      }
    } else {
      const selfClosing = rawTag.endsWith('/');
      const nameMatch = rawTag.match(/^([A-Za-z_][\w:.-]*)/);
      if (!nameMatch) {
        errors.push({
          line: startPos.line,
          column: startPos.column,
          message: `Invalid XML tag name in "<${rawTag}>".`,
          severity: 'error',
          code: 'XML_INVALID_NAME',
        });
      } else {
        const tagName = nameMatch[1];
        if (stack.length === 0) {
          rootCount++;
          if (rootCount > 1) {
            warnings.push({
              line: startPos.line,
              column: startPos.column,
              message: `Multiple root elements detected (<${tagName}>); standard XML has a single root.`,
              severity: 'warning',
              code: 'XML_MULTIPLE_ROOTS',
            });
          }
        }
        if (!selfClosing) {
          stack.push({ tag: tagName, line: startPos.line, column: startPos.column });
        }
      }
    }

    i = j + 1;
  }

  if (errors.length === 0 && stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    errors.push({
      line: unclosed.line,
      column: unclosed.column,
      message: `Unclosed XML tag <${unclosed.tag}> (expected </${unclosed.tag}> before end of file).`,
      severity: 'error',
      code: 'XML_UNCLOSED_ELEMENT',
    });
  }

  const enrichedErrors = errors.map((err) => ({
    ...err,
    snippet: err.snippet ?? buildCodeSnippet(text, err.line, err.column),
  }));

  return {
    valid: enrichedErrors.length === 0,
    isEmpty: false,
    mode: 'xml',
    errors: enrichedErrors,
    warnings,
    stats: computeStats(text, { documentCount: rootCount }),
  };
}

export function validateSyntax(text: string, mode: CheckerMode): SyntaxValidationResult {
  switch (mode) {
    case 'yaml':
      return validateYamlSyntax(text);
    case 'json':
      return validateJsonSyntax(text);
    case 'xml':
      return validateXmlSyntax(text);
  }
}

export function formatSyntaxContent(text: string, mode: CheckerMode): FormatSyntaxResult {
  const validation = validateSyntax(text, mode);
  if (validation.isEmpty) {
    return { ok: true, formatted: text };
  }
  if (!validation.valid) {
    const first = validation.errors[0];
    return {
      ok: false,
      error: `Fix syntax error at line ${first.line}, col ${first.column} before formatting: ${first.message}`,
    };
  }

  try {
    if (mode === 'json') {
      return { ok: true, formatted: JSON.stringify(JSON.parse(text), null, 2) };
    }
    if (mode === 'yaml') {
      const docs = YAML.parseAllDocuments(text);
      const formatted = docs
        .map((doc) => doc.toString({ indent: 2 }).trimEnd())
        .join('\n---\n');
      return { ok: true, formatted };
    }
    return { ok: true, formatted: formatUnstructuredXml(text) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
