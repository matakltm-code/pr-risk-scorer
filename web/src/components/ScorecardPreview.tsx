import { useEffect, useState } from 'react';
import { Check, CheckCircle2, ChevronDown, Copy } from 'lucide-react';
import { copyToClipboard } from '../lib/clipboard';
import { formatFileLocation } from '../lib/diffParser';
import { formatScorecardMarkdown } from '../lib/reporter';
import type { RiskTone, ScanResult } from '../lib/types';

interface ScorecardPreviewProps {
  result: ScanResult;
  threshold: number;
  prNumber: number;
}

function toneClasses(tone: RiskTone) {
  if (tone === 'high') {
    return {
      pill: 'bg-risk-high-container text-on-risk-high-container border-risk-high/25',
      dot: 'bg-risk-high',
      bar: 'bg-risk-high',
    };
  }
  if (tone === 'medium') {
    return {
      pill: 'bg-risk-medium-container text-on-risk-medium-container border-risk-medium/25',
      dot: 'bg-risk-medium',
      bar: 'bg-risk-medium',
    };
  }
  return {
    pill: 'bg-risk-low-container text-on-risk-low-container border-risk-low/25',
    dot: 'bg-risk-low',
    bar: 'bg-risk-low',
  };
}

export function ScorecardPreview({ result, threshold, prNumber }: ScorecardPreviewProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopyMarkdown = async () => {
    const md = formatScorecardMarkdown(result, threshold);
    await copyToClipboard(md);
    setCopied(true);
  };

  const overall = toneClasses(result.tone);
  const blocked = result.score >= threshold;

  return (
    <article className="rounded-md bg-surface-container border border-outline-variant overflow-hidden flex flex-col">
      <header className="px-3.5 sm:px-4 py-2.5 bg-surface-container-low border-b border-outline-variant flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-6 h-6 rounded-full bg-primary text-on-primary flex items-center justify-center font-mono text-label-sm shrink-0"
            aria-hidden="true"
          >
            PR
          </span>
          <span className="font-body text-title-sm text-on-surface truncate">
            pr-risk-scorer
          </span>
          <span className="px-1.5 py-0.5 rounded-sm bg-surface-variant text-on-surface-variant font-mono text-label-sm shrink-0">
            bot
          </span>
          <span className="hidden sm:inline font-body text-body-sm text-on-surface-variant whitespace-nowrap">
            commented on PR #{prNumber}
          </span>
        </div>

        <button
          type="button"
          onClick={handleCopyMarkdown}
          className="inline-flex items-center justify-center gap-1.5 min-h-8 px-2.5 sm:px-3 py-1 rounded bg-surface-container text-on-surface font-body text-label-md border border-outline hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-risk-low" aria-hidden="true" />
          ) : (
            <Copy className="w-3.5 h-3.5 text-on-surface-variant" aria-hidden="true" />
          )}
          <span>{copied ? 'Copied' : 'Copy Markdown'}</span>
        </button>
      </header>

      <div className="p-3.5 sm:p-5 flex-1 flex flex-col gap-4 sm:gap-5">
        {/* Score Header */}
        <div className="pb-3.5 sm:pb-4 border-b border-outline-variant flex flex-col gap-2">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-4">
            <div className="flex items-baseline gap-2">
              <span className="font-headline text-display-lg-mobile sm:text-display-lg text-on-surface tabular-nums leading-none">
                {result.score}
              </span>
              <span className="font-mono text-mono-md text-on-surface-variant tabular-nums">
                / 100
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span
                role="status"
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full border ${overall.pill}`}
              >
                <span className={`w-2 h-2 rounded-full ${overall.dot}`} aria-hidden="true" />
                <span className="font-body text-label-md whitespace-nowrap">
                  {result.label}
                </span>
              </span>
              <span
                className={`px-2.5 py-1 rounded-sm border font-mono text-mono-sm tabular-nums whitespace-nowrap ${
                  blocked
                    ? 'bg-risk-high-container text-on-risk-high-container border-risk-high/25'
                    : 'bg-surface-container-low text-on-surface-variant border-outline-variant'
                }`}
              >
                {blocked ? `Merge Blocked (≥${threshold})` : `Merge Allowed (<${threshold})`}
              </span>
            </div>
          </div>

          {result.escalation && (
            <p className="font-mono text-mono-sm text-on-risk-high-container">
              Base weighted score: {result.escalation.baseScore}/100 · Escalated to{' '}
              {result.escalation.escalatedScore}/100 — {result.escalation.reason}
            </p>
          )}
          {result.ignoredFiles > 0 && (
            <p className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
              {result.ignoredFiles} {result.ignoredFiles === 1 ? 'file' : 'files'} ignored (binary, lockfile, or generated path)
            </p>
          )}
        </div>

        {/* Weighted Breakdown Bars */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-body text-title-sm text-on-surface">
              Weighted Risk Breakdown
            </h3>
            <span className="font-mono text-mono-sm text-on-surface-variant">
              Points / Max Weight
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
            {result.breakdown.map((item) => {
              const pct = item.max > 0 ? Math.min(100, Math.round((item.score / item.max) * 100)) : 0;
              const tone = toneClasses(item.tone);
              return (
                <div
                  key={item.id}
                  className="p-2.5 rounded border border-outline-variant bg-surface flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-body text-label-md text-on-surface">
                      {item.label}
                    </span>
                    <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                      {item.score}/{item.max}
                    </span>
                  </div>
                  <div
                    className="w-full h-1.5 rounded-full bg-surface-variant overflow-hidden"
                    role="progressbar"
                    aria-label={`${item.label} risk points`}
                    aria-valuenow={item.score}
                    aria-valuemin={0}
                    aria-valuemax={item.max}
                  >
                    <div
                      className={`h-full rounded-full ${tone.bar} transition-[width] duration-panel-expand ease-panel-expand`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                    {item.findingCount === 0
                      ? '0 findings'
                      : `${item.findingCount} ${item.findingCount === 1 ? 'finding' : 'findings'}${
                          item.rawScore > item.max ? ` · raw ${item.rawScore} capped` : ''
                        }`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Expandable Findings List */}
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-body text-title-sm text-on-surface">
              Deterministic Findings
            </h3>
            <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
              {result.findings.length} {result.findings.length === 1 ? 'finding' : 'findings'}
            </span>
          </div>

          {result.findings.length === 0 ? (
            <div className="p-4 rounded-md border border-outline-variant bg-risk-low-container/60 flex items-start gap-3">
              <CheckCircle2
                className="w-4 h-4 text-risk-low shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="flex flex-col gap-0.5">
                <span className="font-body text-title-sm text-on-risk-low-container">
                  All deterministic checks passed
                </span>
                <p className="font-body text-body-sm text-on-surface-variant">
                  No unsafe migrations, leaked credentials, missing test pairings, or breaking API changes were detected in this diff.
                </p>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-outline-variant rounded-md border border-outline-variant bg-surface-container">
              {result.findings.map((finding, idx) => {
                const ft = toneClasses(finding.tone);
                const location = formatFileLocation(finding.file, finding.line);
                return (
                  <details key={finding.id} open={idx === 0} className="finding-item group">
                    <summary className="flex items-start sm:items-center justify-between gap-2.5 sm:gap-3 px-3 sm:px-3.5 py-2.5 cursor-pointer hover:bg-surface-container-low transition-colors duration-state-change ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-primary">
                      <div className="flex items-start sm:items-center gap-2 sm:gap-2.5 min-w-0">
                        <span
                          className={`px-2 py-0.5 rounded-full border font-mono text-label-sm tabular-nums shrink-0 mt-0.5 sm:mt-0 ${ft.pill}`}
                        >
                          +{finding.points}
                        </span>
                        <span className="font-body text-title-sm text-on-surface leading-snug">
                          {finding.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 mt-0.5 sm:mt-0">
                        <span className="hidden sm:inline-flex px-2 py-0.5 rounded-sm bg-surface-container-low border border-outline-variant font-mono text-mono-sm text-on-surface-variant tabular-nums">
                          {location}
                        </span>
                        <ChevronDown
                          className="w-4 h-4 text-on-surface-variant group-open:rotate-180 transition-transform duration-panel-expand ease-panel-expand"
                          aria-hidden="true"
                        />
                      </div>
                    </summary>

                    <div className="px-3 sm:px-3.5 pb-3 pt-2 bg-surface-container-low/60 flex flex-col gap-1.5 border-t border-outline-variant/60">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                        <span className="font-mono text-mono-sm text-primary font-semibold shrink-0">
                          {finding.rule}
                        </span>
                        <span className="font-mono text-mono-sm text-on-surface-variant">
                          · {finding.severity}
                        </span>
                        <span className="sm:hidden px-1.5 py-0.5 rounded-sm bg-surface-container border border-outline-variant font-mono text-mono-sm text-on-surface-variant break-all min-w-0">
                          {location}
                        </span>
                      </div>
                      <p className="font-body text-body-sm text-on-surface-variant">
                        {finding.detail}
                      </p>
                      <p className="font-body text-body-sm text-on-surface">
                        <span className="font-semibold">Fix:</span> {finding.recommendation}
                      </p>
                    </div>
                  </details>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
