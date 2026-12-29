import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IGNORE_PATTERNS,
  formatFileLocation,
  globToRegExp,
  parseUnifiedDiff,
  shouldIgnorePath,
} from '../src/diffParser';

describe('parseUnifiedDiff', () => {
  it('handles empty input and leading preamble text before any diff header', () => {
    const parsed = parseUnifiedDiff('');
    expect(parsed.files).toHaveLength(0);
    expect(parsed.totalAdditions).toBe(0);
    expect(parsed.totalDeletions).toBe(0);
    expect(parsed.summary).toBe('0 files changed');

    const withPreamble = parseUnifiedDiff('commit message line\n\ndiff --git a/x.ts b/x.ts\n@@ -1,0 +1,1 @@\n+const x = 1;');
    expect(withPreamble.files).toHaveLength(1);
  });

  it('parses multi-file unified diffs with CRLF line endings and tracks exact line numbers', () => {
    const raw = [
      'diff --git a/src/a.ts b/src/a.ts',
      'index 1111111..2222222 100644',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -10,3 +10,3 @@ export const a = () => {',
      ' const keep = 1;',
      '-const oldVal = 2;',
      '+const newVal = 3;',
      '\\ No newline at end of file',
      'diff --git a/src/b.ts b/src/b.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/b.ts',
      '@@ -0,0 +1,2 @@',
      '+export const x = 1;',
      '+export const y = 2;',
    ].join('\r\n');

    const parsed = parseUnifiedDiff(raw);
    expect(parsed.files).toHaveLength(2);
    expect(parsed.summary).toBe('2 files changed (+3, -1)');

    const [a, b] = parsed.files;
    expect(a.path).toBe('src/a.ts');
    expect(a.addedLines).toEqual([{ content: 'const newVal = 3;', lineNumber: 11 }]);
    expect(a.removedLines).toEqual([{ content: 'const oldVal = 2;', lineNumber: 11 }]);
    expect(b.isNewFile).toBe(true);
    expect(b.additions).toBe(2);
  });

  it('handles deleted files, renames, similarity headers, and diff headers without a/ b/ prefixes', () => {
    const raw = [
      'diff --git a/old.ts b/old.ts',
      'deleted file mode 100644',
      'similarity index 100%',
      'rename from old.ts',
      'rename to /dev/null',
      '--- old.ts',
      '+++ /dev/null',
      '@@ -1,1 +0,0 @@',
      '-export const gone = true;',
    ].join('\n');

    const parsed = parseUnifiedDiff(raw);
    expect(parsed.files).toHaveLength(1);
    expect(parsed.files[0].isDeletedFile).toBe(true);
    expect(parsed.files[0].isRenamed).toBe(true);
    expect(parsed.files[0].path).toBe('old.ts');
    expect(parsed.files[0].deletions).toBe(1);
    expect(parsed.summary).toBe('1 file changed (+0, -1)');
  });

  it('marks files as renamed when oldPath and newPath differ without rename headers', () => {
    const raw = [
      'diff --git a/src/oldName.ts b/src/newName.ts',
      '--- a/src/oldName.ts',
      '+++ b/src/newName.ts',
      '@@ -1,1 +1,1 @@',
      '-export const v = 1;',
      '+export const v = 2;',
    ].join('\n');

    const parsed = parseUnifiedDiff(raw);
    expect(parsed.files).toHaveLength(1);
    expect(parsed.files[0].isRenamed).toBe(true);
    expect(parsed.files[0].path).toBe('src/newName.ts');
  });

  it('marks binary files cleanly without inventing additions or deletions', () => {
    const raw = [
      'diff --git a/assets/logo.png b/assets/logo.png',
      'Binary files a/assets/logo.png and b/assets/logo.png differ',
      'diff --git a/assets/icon.bin b/assets/icon.bin',
      'GIT binary patch',
      'literal 0',
    ].join('\n');

    const parsed = parseUnifiedDiff(raw);
    expect(parsed.files).toHaveLength(2);
    expect(parsed.files[0].isBinary).toBe(true);
    expect(parsed.files[0].additions).toBe(0);
    expect(parsed.files[1].isBinary).toBe(true);
  });

  it('handles deleted file header where newPath is /dev/null on diff --git line', () => {
    const raw = [
      'diff --git a/removed.ts b//dev/null',
      '@@ -1,1 +0,0 @@',
      '-gone',
    ].join('\n');
    const parsed = parseUnifiedDiff(raw);
    expect(parsed.files).toHaveLength(1);
    expect(parsed.files[0].path).toBe('removed.ts');
  });

  it('handles minimal patch fragments without diff --git headers or hunks', () => {
    const raw = ['+addedLine', '-removedLine'].join('\n');
    const parsed = parseUnifiedDiff(raw);
    expect(parsed.files).toHaveLength(1);
    expect(parsed.files[0].path).toBe('patch.diff');
    expect(parsed.files[0].addedLines).toEqual([{ content: 'addedLine', lineNumber: 1 }]);
    expect(parsed.files[0].removedLines).toEqual([{ content: 'removedLine', lineNumber: 1 }]);
    expect(parsed.files[0].lines[0].newLineNumber).toBeNull();
    expect(parsed.files[0].lines[1].oldLineNumber).toBeNull();
  });

  it('handles raw headerless context lines inside an active file without a hunk', () => {
    const raw = [
      'diff --git a/notes.txt b/notes.txt',
      'just context',
      '',
    ].join('\n');
    const parsed = parseUnifiedDiff(raw);
    expect(parsed.files).toHaveLength(1);
    expect(parsed.files[0].lines.some((l) => l.kind === 'context' && l.oldLineNumber === null)).toBe(true);
  });

  it('handles file metadata headers without a prior diff --git line', () => {
    const raw = [
      '--- a/solo.ts',
      '+++ b/solo.ts',
      '@@ -1,1 +1,1 @@',
      '-old',
      '+new',
    ].join('\n');
    const parsed = parseUnifiedDiff(raw);
    expect(parsed.files).toHaveLength(1);
    expect(parsed.files[0].path).toBe('solo.ts');
  });
});

describe('globToRegExp & shouldIgnorePath', () => {
  it('matches default lockfiles, vendored/dist paths, minified files, and custom globs', () => {
    expect(shouldIgnorePath('package-lock.json', DEFAULT_IGNORE_PATTERNS)).toBe(true);
    expect(shouldIgnorePath('./vendor/pkg/index.php', DEFAULT_IGNORE_PATTERNS)).toBe(true);
    expect(shouldIgnorePath('web/dist/app.min.js', DEFAULT_IGNORE_PATTERNS)).toBe(true);
    expect(shouldIgnorePath('app.min.js', DEFAULT_IGNORE_PATTERNS)).toBe(true);
    expect(shouldIgnorePath('src/service.ts', DEFAULT_IGNORE_PATTERNS)).toBe(false);
    expect(globToRegExp('/docs/v?.md').test('docs/v2.md')).toBe(true);
    expect(globToRegExp('docs/v?.md').test('docs/v10.md')).toBe(false);
  });
});

describe('formatFileLocation', () => {
  it('formats path with and without line number', () => {
    expect(formatFileLocation('src/a.ts', 42)).toBe('src/a.ts:42');
    expect(formatFileLocation('src/a.ts', null)).toBe('src/a.ts');
  });
});
