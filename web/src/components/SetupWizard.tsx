import { useEffect, useMemo, useState } from 'react';
import { Check, CheckCircle2, Copy, FileCode2, KeyRound, ShieldCheck } from 'lucide-react';
import { copyToClipboard } from '../lib/clipboard';
import { generateWorkflowYaml } from '../lib/reporter';
import type { StackAdapter, WizardConfig } from '../lib/types';

interface SetupWizardProps {
  config: WizardConfig;
  onChangeConfig: (next: WizardConfig) => void;
}

const ADAPTER_OPTIONS: Array<{ id: StackAdapter; label: string }> = [
  { id: 'generic', label: 'Generic' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'laravel', label: 'Laravel' },
  { id: 'python', label: 'Python' },
];

export function SetupWizard({ config, onChangeConfig }: SetupWizardProps) {
  const [copied, setCopied] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!copiedSecret) return;
    const timer = window.setTimeout(() => setCopiedSecret(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copiedSecret]);

  const workflowYaml = useMemo(() => generateWorkflowYaml(config), [config]);

  const handleCopyYaml = async () => {
    await copyToClipboard(workflowYaml);
    setCopied(true);
  };

  const handleCopySecretName = async () => {
    await copyToClipboard('GEMINI_API_KEY');
    setCopiedSecret(true);
  };

  return (
    <section id="setup-wizard" className="border-t border-outline-variant bg-surface-container py-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h2 className="font-headline text-headline-lg text-on-surface">
            Step-by-Step Repo Setup Wizard
          </h2>
          <p className="font-body text-body-md text-on-surface-variant">
            Configure your stack adapter and merge gate threshold to generate a least-privilege GitHub Action workflow.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Controls (5 cols) */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            {/* 1. Stack Adapter */}
            <div className="p-4 rounded-md bg-surface border border-outline-variant flex flex-col gap-3">
              <span className="font-body text-title-sm text-on-surface">
                1. Stack Adapter
              </span>
              <div
                role="radiogroup"
                aria-label="Stack adapter"
                className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2"
              >
                {ADAPTER_OPTIONS.map((option) => {
                  const active = config.adapter === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onChangeConfig({ ...config, adapter: option.id })}
                      className={
                        active
                          ? 'px-3 py-2 rounded border border-primary bg-primary-container text-on-primary-container font-body text-label-md text-left flex items-center justify-between gap-2 transition-colors duration-state-change ease-state-change cursor-pointer'
                          : 'px-3 py-2 rounded border border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-low font-body text-label-md text-left flex items-center justify-between gap-2 transition-colors duration-state-change ease-state-change cursor-pointer'
                      }
                    >
                      <span className="whitespace-nowrap">{option.label}</span>
                      {active && (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Block Merge Threshold */}
            <div className="flex flex-col gap-2.5 p-4 rounded-md border border-outline-variant bg-surface">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="merge-threshold-slider"
                  className="font-body text-title-sm text-on-surface"
                >
                  2. Block Merge Threshold
                </label>
                <span className="font-mono text-mono-sm text-primary tabular-nums px-2 py-0.5 rounded-sm bg-primary-container">
                  {config.threshold} / 100
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                  0
                </span>
                <input
                  id="merge-threshold-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={config.threshold}
                  onChange={(e) =>
                    onChangeConfig({ ...config, threshold: Number(e.target.value) })
                  }
                  className="risk-slider w-full"
                />
                <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                  100
                </span>
              </div>
              <span className="font-body text-body-sm text-on-surface-variant">
                Fails the GitHub status check when deterministic risk score meets or exceeds this value.
              </span>
            </div>

            {/* 3. Optional AI Summary */}
            <div
              onClick={() => onChangeConfig({ ...config, aiSummary: !config.aiSummary })}
              className="flex items-center justify-between gap-4 p-4 rounded-md border border-outline-variant bg-surface cursor-pointer"
            >
              <div className="flex flex-col gap-0.5">
                <span className="font-body text-title-sm text-on-surface">
                  3. Optional AI Summary
                </span>
                <span id="ai-toggle-description" className="font-body text-body-sm text-on-surface-variant">
                  Adds an optional <code className="font-mono text-mono-sm text-on-surface">GEMINI_API_KEY</code> env block for prose context after deterministic scoring.
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={config.aiSummary}
                aria-describedby="ai-toggle-description"
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeConfig({ ...config, aiSummary: !config.aiSummary });
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-state-change ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer ${
                  config.aiSummary
                    ? 'bg-primary border-primary'
                    : 'bg-surface-variant border-outline'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full shadow-sm transition-transform duration-state-change ease-state-change ${
                    config.aiSummary
                      ? 'translate-x-6 bg-on-primary'
                      : 'translate-x-1 bg-surface-container'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Live Generated YAML (7 cols) */}
          <div className="lg:col-span-7 flex flex-col gap-4">
            <div className="rounded-md bg-code-surface text-on-code-surface border border-outline overflow-hidden">
              <div className="px-4 py-2.5 border-b border-outline/20 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <FileCode2 className="w-4 h-4 text-code-muted shrink-0" aria-hidden="true" />
                  <span className="font-mono text-mono-sm text-on-code-surface truncate">
                    .github/workflows/pr-risk.yml
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyYaml}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-on-code-surface/10 text-on-code-surface hover:bg-on-code-surface/20 font-body text-label-sm transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copied ? 'Copied' : 'Copy Workflow'}</span>
                </button>
              </div>
              <pre className="p-4 overflow-x-auto font-mono text-mono-sm leading-relaxed text-on-code-surface">
                <code>{workflowYaml}</code>
              </pre>
            </div>

            {config.aiSummary && (
              <div
                role="region"
                aria-label="Optional AI Summary secret setup"
                className="p-4 rounded-md bg-primary-container/60 border border-primary/25 flex flex-col gap-3"
              >
                <div className="flex items-start gap-2.5">
                  <KeyRound className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <h3 className="font-body text-title-sm text-on-primary-container">
                      Repository Secret Setup for AI Summary
                    </h3>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Add your key under{' '}
                      <span className="font-semibold text-on-surface">
                        Settings → Secrets and variables → Actions → New repository secret
                      </span>{' '}
                      using this exact name:
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded bg-surface-container border border-outline-variant">
                  <code className="font-mono text-mono-sm font-semibold text-primary break-all">
                    GEMINI_API_KEY
                  </code>
                  <button
                    type="button"
                    onClick={handleCopySecretName}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-surface-container-low text-on-surface hover:bg-surface-variant border border-outline-variant font-body text-label-sm transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {copiedSecret ? (
                      <Check className="w-3.5 h-3.5 text-risk-low" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-on-surface-variant" aria-hidden="true" />
                    )}
                    <span>{copiedSecret ? 'Copied' : 'Copy Name'}</span>
                  </button>
                </div>

                <div className="flex flex-col gap-1.5 font-body text-body-sm text-on-surface-variant">
                  <p>
                    <span className="font-semibold text-on-surface">No extra GitHub token needed:</span>{' '}
                    <code className="font-mono text-mono-sm text-on-surface">GITHUB_TOKEN</code> is created automatically by GitHub Actions — just keep{' '}
                    <code className="font-mono text-mono-sm text-on-surface">pull-requests: write</code> in the workflow above.
                  </p>
                  <p className="flex items-start gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-risk-low shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Deterministic scoring always runs first, detected secrets are redacted before calling Gemini, and a missing key or 8-second timeout won&apos;t fail your PR check.
                    </span>
                  </p>
                </div>
              </div>
            )}

            {/* 3-Step Install Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-md bg-surface border border-outline-variant flex flex-col gap-1">
                <span className="font-mono text-label-sm text-primary">
                  1. Add workflow
                </span>
                <span className="font-body text-body-sm text-on-surface-variant">
                  Commit <code className="font-mono text-mono-sm text-on-surface">.github/workflows/pr-risk.yml</code> to your default branch.
                </span>
              </div>
              <div className="p-3 rounded-md bg-surface border border-outline-variant flex flex-col gap-1">
                <span className="font-mono text-label-sm text-primary">
                  2. Open PR
                </span>
                <span className="font-body text-body-sm text-on-surface-variant">
                  Least-privilege scan runs on opened and synchronized PRs.
                </span>
              </div>
              <div className="p-3 rounded-md bg-surface border border-outline-variant flex flex-col gap-1">
                <span className="font-mono text-label-sm text-primary">
                  3. Review scorecard
                </span>
                <span className="font-body text-body-sm text-on-surface-variant">
                  Inspect weighted findings and merge gate status.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
