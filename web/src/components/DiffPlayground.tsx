import { useMemo } from 'react';
import { FileDiff, Zap } from 'lucide-react';
import { parseUnifiedDiff } from '../lib/diffParser';
import { PRESET_SAMPLES } from '../lib/presets';
import type { DiffLine, PresetKey, StackAdapter } from '../lib/types';

interface DiffPlaygroundProps {
  activePreset: PresetKey | null;
  rawDiff: string;
  isEditMode: boolean;
  adapter: StackAdapter;
  summary: string;
  onSelectPreset: (key: PresetKey) => void;
  onChangeRawDiff: (value: string) => void;
  onToggleEditMode: () => void;
  onRunScan: () => void;
}

function lineClassName(kind: DiffLine['kind']): string {
  switch (kind) {
    case 'meta':
      return 'bg-surface-container-low text-on-surface-variant font-semibold';
    case 'hunk':
      return 'bg-primary-container text-on-primary-container';
    case 'add':
      return 'bg-diff-add-bg text-diff-add-text';
    case 'del':
      return 'bg-diff-del-bg text-diff-del-text';
    default:
      return 'text-on-surface';
  }
}

export function DiffPlayground({
  activePreset,
  rawDiff,
  isEditMode,
  adapter,
  summary,
  onSelectPreset,
  onChangeRawDiff,
  onToggleEditMode,
  onRunScan,
}: DiffPlaygroundProps) {
  const parsed = useMemo(() => parseUnifiedDiff(rawDiff), [rawDiff]);

  const flattenedLines = useMemo(() => {
    const out: Array<{ key: string; line: DiffLine }> = [];
    parsed.files.forEach((file, fileIdx) => {
      file.lines.forEach((line, lineIdx) => {
        out.push({ key: `${fileIdx}-${file.path}-${lineIdx}`, line });
      });
    });
    return out;
  }, [parsed]);

  const isEmpty = rawDiff.trim().length === 0;

  return (
    <article className="rounded-md bg-surface-container border border-outline-variant overflow-hidden flex flex-col">
      <header className="px-3.5 sm:px-4 py-2.5 bg-surface-container-low border-b border-outline-variant flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5">
        <div className="flex items-center gap-2 shrink-0">
          <FileDiff className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
          <span className="font-body text-title-sm text-on-surface whitespace-nowrap">
            Git Diff Input
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Preset diff samples"
          className="flex flex-nowrap items-center gap-1 overflow-x-auto scrollbar-none max-w-full -mx-0.5 px-0.5 py-0.5"
        >
          {PRESET_SAMPLES.map((preset) => {
            const active = activePreset === preset.key;
            return (
              <button
                key={preset.key}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onSelectPreset(preset.key)}
                className={
                  active
                    ? 'px-2.5 py-1.5 sm:py-1 rounded-sm bg-surface-container text-primary border border-outline font-body text-label-sm whitespace-nowrap shrink-0 transition-colors duration-state-change ease-state-change cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary'
                    : 'px-2.5 py-1.5 sm:py-1 rounded-sm text-on-surface-variant hover:text-on-surface border border-transparent font-body text-label-sm whitespace-nowrap shrink-0 transition-colors duration-state-change ease-state-change cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary'
                }
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </header>

      <div className="px-3.5 sm:px-4 py-1.5 bg-surface border-b border-outline-variant flex items-center justify-between gap-2">
        <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums truncate">
          {summary}
        </span>
        <button
          type="button"
          onClick={onToggleEditMode}
          className="inline-flex items-center min-h-9 px-2.5 -mr-2 rounded-sm font-body text-label-sm text-primary hover:bg-primary-container/60 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary transition-colors duration-state-change ease-state-change"
        >
          {isEditMode ? 'View highlighted diff' : 'Edit raw diff'}
        </button>
      </div>

      {!isEditMode ? (
        <div className="flex-1 flex flex-col bg-surface-container min-h-[22rem] sm:min-h-[24rem]">
          {!isEmpty && (
            <div className="sm:hidden px-3.5 py-1.5 border-b border-outline-variant/60 bg-surface-container-low/50 flex items-center justify-end">
              <span className="font-mono text-mono-sm text-on-surface-variant">
                Scroll horizontally →
              </span>
            </div>
          )}
          <div className="flex-1 overflow-x-auto py-3 font-mono text-mono-sm leading-relaxed">
            {isEmpty ? (
              <div className="h-full min-h-[20rem] flex flex-col items-center justify-center gap-2 px-6 text-center">
                <p className="font-body text-title-sm text-on-surface">
                  No diff loaded
                </p>
                <p className="font-body text-body-sm text-on-surface-variant max-w-xs">
                  Select a preset sample above or switch to raw diff mode to paste a unified git patch.
                </p>
                <button
                  type="button"
                  onClick={onToggleEditMode}
                  className="mt-1 px-3 py-1.5 rounded border border-outline bg-surface text-on-surface font-body text-label-md hover:bg-surface-container-low cursor-pointer"
                >
                  Paste raw diff
                </button>
              </div>
            ) : (
              <div role="region" aria-label="Syntax-highlighted git diff" className="min-w-max">
                {flattenedLines.map(({ key, line }) => (
                  <div
                    key={key}
                    className={`flex items-stretch px-2 ${lineClassName(line.kind)}`}
                  >
                    <span
                      className="w-7 sm:w-8 pr-2 text-right select-none text-on-surface-variant/60 tabular-nums shrink-0"
                      aria-hidden="true"
                    >
                      {line.oldLineNumber ?? ''}
                    </span>
                    <span
                      className="w-7 sm:w-8 pr-2.5 mr-2.5 text-right select-none text-on-surface-variant/60 tabular-nums shrink-0 border-r border-outline-variant/70"
                      aria-hidden="true"
                    >
                      {line.newLineNumber ?? ''}
                    </span>
                    <span className="whitespace-pre pr-4">{line.content || ' '}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col bg-surface-container p-3 min-h-[24rem]">
          <label htmlFor="raw-diff-editor" className="sr-only">
            Unified Git Diff Editor
          </label>
          <textarea
            id="raw-diff-editor"
            value={rawDiff}
            onChange={(e) => onChangeRawDiff(e.target.value)}
            spellCheck={false}
            placeholder="Paste a unified git diff (e.g. diff --git a/file.ts b/file.ts)..."
            className="flex-1 w-full min-h-[22.5rem] p-3 rounded-sm bg-surface border border-outline font-mono text-mono-sm text-on-surface leading-relaxed focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary resize-y"
          />
        </div>
      )}

      <footer className="px-4 py-3 bg-surface-container-low border-t border-outline-variant flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono text-mono-sm text-on-surface-variant">
          Adapter: {adapter} · 0 LLM calls
        </span>
        <button
          type="button"
          onClick={onRunScan}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-primary text-on-primary font-body text-label-md border border-primary hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:opacity-90 transition-opacity duration-state-change ease-state-change whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Zap className="w-4 h-4" aria-hidden="true" />
          <span>Run Deterministic Scan</span>
        </button>
      </footer>
    </article>
  );
}
