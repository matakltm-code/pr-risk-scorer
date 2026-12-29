import type { DiffFile, DiffLine, ParsedDiff } from './types';

const HUNK_HEADER_RE = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/;
const DIFF_GIT_RE = /^diff --git a\/(.+?)\s+b\/(.+)$/;

export const DEFAULT_IGNORE_PATTERNS: readonly string[] = [
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
  'composer.lock',
  'poetry.lock',
  'Cargo.lock',
  'go.sum',
  'vendor/**',
  'node_modules/**',
  'dist/**',
  'build/**',
  '**/*.min.js',
  '**/*.min.css',
  '**/*.generated.*',
  '**/*.snap',
];

function normalizePath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '/dev/null') return trimmed;
  if (trimmed.startsWith('a/') || trimmed.startsWith('b/')) {
    return trimmed.slice(2);
  }
  return trimmed;
}

export function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.trim().replace(/^\/+/, '');
  let regex = '^';
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') {
          regex += '(?:.*/)?';
          i += 3;
        } else {
          regex += '.*';
          i += 2;
        }
      } else {
        regex += '[^/]*';
        i += 1;
      }
    } else if (ch === '?') {
      regex += '[^/]';
      i += 1;
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      regex += `\\${ch}`;
      i += 1;
    } else {
      regex += ch;
      i += 1;
    }
  }

  regex += '$';
  return new RegExp(regex, 'i');
}

export function shouldIgnorePath(filePath: string, patterns: readonly string[]): boolean {
  const normalized = filePath.replace(/\\/g, '/').replace(/^\.\//, '');
  return patterns.some((pattern) => globToRegExp(pattern).test(normalized));
}

function finalizeFile(file: DiffFile | null): DiffFile | null {
  if (!file) return null;
  if (file.oldPath !== file.newPath && file.oldPath !== '/dev/null' && file.newPath !== '/dev/null') {
    file.isRenamed = true;
  }
  return file;
}

export function parseUnifiedDiff(rawDiff: string): ParsedDiff {
  const normalized = rawDiff.replace(/\r\n/g, '\n');
  const rawLines = normalized.split('\n');

  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;

  const ensureFile = (fallbackPath = 'patch.diff'): DiffFile => {
    if (!current) {
      current = {
        oldPath: fallbackPath,
        newPath: fallbackPath,
        path: fallbackPath,
        additions: 0,
        deletions: 0,
        isNewFile: false,
        isDeletedFile: false,
        isRenamed: false,
        isBinary: false,
        lines: [],
        addedLines: [],
        removedLines: [],
      };
    }
    return current;
  };

  for (const line of rawLines) {
    const gitMatch = DIFF_GIT_RE.exec(line);
    if (gitMatch) {
      const done = finalizeFile(current);
      if (done) files.push(done);

      const oldPath = gitMatch[1];
      const newPath = gitMatch[2];
      current = {
        oldPath,
        newPath,
        path: newPath !== '/dev/null' ? newPath : oldPath,
        additions: 0,
        deletions: 0,
        isNewFile: false,
        isDeletedFile: false,
        isRenamed: false,
        isBinary: false,
        lines: [{ kind: 'meta', content: line, oldLineNumber: null, newLineNumber: null }],
        addedLines: [],
        removedLines: [],
      };
      inHunk = false;
      continue;
    }

    if (line.startsWith('new file mode')) {
      const file = ensureFile();
      file.isNewFile = true;
      file.lines.push({ kind: 'meta', content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }

    if (line.startsWith('deleted file mode')) {
      const file = ensureFile();
      file.isDeletedFile = true;
      file.lines.push({ kind: 'meta', content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }

    if (line.startsWith('rename from ') || line.startsWith('rename to ')) {
      const file = ensureFile();
      file.isRenamed = true;
      file.lines.push({ kind: 'meta', content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }

    if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) {
      const file = ensureFile();
      file.isBinary = true;
      file.lines.push({ kind: 'meta', content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }

    if (line.startsWith('index ') || line.startsWith('similarity index ')) {
      const file = ensureFile();
      file.lines.push({ kind: 'meta', content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }

    if (line.startsWith('--- ')) {
      const file = ensureFile();
      const oldPath = normalizePath(line.slice(4));
      file.oldPath = oldPath;
      if (oldPath === '/dev/null') file.isNewFile = true;
      file.lines.push({ kind: 'meta', content: line, oldLineNumber: null, newLineNumber: null });
      inHunk = false;
      continue;
    }

    if (line.startsWith('+++ ')) {
      const file = ensureFile();
      const newPath = normalizePath(line.slice(4));
      file.newPath = newPath;
      if (newPath === '/dev/null') {
        file.isDeletedFile = true;
      } else {
        file.path = newPath;
      }
      file.lines.push({ kind: 'meta', content: line, oldLineNumber: null, newLineNumber: null });
      inHunk = false;
      continue;
    }

    const hunkMatch = HUNK_HEADER_RE.exec(line);
    if (hunkMatch) {
      const file = ensureFile();
      oldLine = Number.parseInt(hunkMatch[1], 10);
      newLine = Number.parseInt(hunkMatch[2], 10);
      inHunk = true;
      file.lines.push({ kind: 'hunk', content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }

    if (line.length === 0 && !current && files.length === 0) {
      continue;
    }

    if (line.startsWith('+') && !line.startsWith('+++')) {
      const file = ensureFile();
      const lineNumber = inHunk ? newLine : file.additions + 1;
      file.additions += 1;
      file.addedLines.push({ content: line.slice(1), lineNumber });
      file.lines.push({
        kind: 'add',
        content: line,
        oldLineNumber: null,
        newLineNumber: inHunk ? newLine : null,
      });
      if (inHunk) newLine += 1;
      continue;
    }

    if (line.startsWith('-') && !line.startsWith('---')) {
      const file = ensureFile();
      const lineNumber = inHunk ? oldLine : file.deletions + 1;
      file.deletions += 1;
      file.removedLines.push({ content: line.slice(1), lineNumber });
      file.lines.push({
        kind: 'del',
        content: line,
        oldLineNumber: inHunk ? oldLine : null,
        newLineNumber: null,
      });
      if (inHunk) oldLine += 1;
      continue;
    }

    if (line.startsWith('\\ No newline at end of file')) {
      const file = ensureFile();
      file.lines.push({ kind: 'meta', content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }

    if (current) {
      const diffLine: DiffLine = {
        kind: 'context',
        content: line,
        oldLineNumber: inHunk ? oldLine : null,
        newLineNumber: inHunk ? newLine : null,
      };
      current.lines.push(diffLine);
      if (inHunk) {
        oldLine += 1;
        newLine += 1;
      }
    }
  }

  const last = finalizeFile(current);
  if (last) files.push(last);

  const totalAdditions = files.reduce((acc, f) => acc + f.additions, 0);
  const totalDeletions = files.reduce((acc, f) => acc + f.deletions, 0);
  const fileCount = files.length;
  const summary =
    fileCount === 0
      ? '0 files changed'
      : `${fileCount} ${fileCount === 1 ? 'file' : 'files'} changed (+${totalAdditions}, -${totalDeletions})`;

  return { files, totalAdditions, totalDeletions, summary };
}

export function formatFileLocation(file: string, line: number | null): string {
  return line !== null ? `${file}:${line}` : file;
}
