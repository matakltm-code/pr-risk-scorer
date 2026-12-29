import { useState } from 'react';
import { Play, Terminal } from 'lucide-react';
import { DiffPlayground } from './components/DiffPlayground';
import { Header } from './components/Header';
import { RulesModal } from './components/RulesModal';
import { ScorecardPreview } from './components/ScorecardPreview';
import { SetupWizard } from './components/SetupWizard';
import { PRESET_BY_KEY } from './lib/presets';
import { scoreDiff } from './lib/scorer';
import type { PresetKey, ScanResult, WizardConfig } from './lib/types';

const INITIAL_PRESET: PresetKey = 'migration';
const INITIAL_WIZARD: WizardConfig = {
  adapter: 'generic',
  threshold: 70,
  aiSummary: false,
};

export default function App() {
  const [activePreset, setActivePreset] = useState<PresetKey | null>(INITIAL_PRESET);
  const [rawDiff, setRawDiff] = useState<string>(PRESET_BY_KEY[INITIAL_PRESET].diff);
  const [isEditMode, setIsEditMode] = useState<boolean>(false);
  const [wizardConfig, setWizardConfig] = useState<WizardConfig>(INITIAL_WIZARD);
  const [rulesModalOpen, setRulesModalOpen] = useState<boolean>(false);
  const [scanResult, setScanResult] = useState<ScanResult>(() =>
    scoreDiff(PRESET_BY_KEY[INITIAL_PRESET].diff, INITIAL_WIZARD.adapter),
  );

  const handleSelectPreset = (key: PresetKey) => {
    const preset = PRESET_BY_KEY[key];
    setActivePreset(key);
    setRawDiff(preset.diff);
    setScanResult(scoreDiff(preset.diff, wizardConfig.adapter));
  };

  const handleChangeRawDiff = (value: string) => {
    setRawDiff(value);
    const matchingPreset = Object.values(PRESET_BY_KEY).find(
      (preset) => preset.diff.trim() === value.trim(),
    );
    setActivePreset(matchingPreset ? matchingPreset.key : null);
  };

  const handleRunScan = () => {
    setScanResult(scoreDiff(rawDiff, wizardConfig.adapter));
  };

  const handleChangeWizardConfig = (next: WizardConfig) => {
    const adapterChanged = next.adapter !== wizardConfig.adapter;
    setWizardConfig(next);
    if (adapterChanged) {
      setScanResult(scoreDiff(rawDiff, next.adapter));
    }
  };

  const currentPrNumber = activePreset ? PRESET_BY_KEY[activePreset].prNumber : 430;

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface font-body">
      <Header onOpenRules={() => setRulesModalOpen(true)} />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="border-b border-outline-variant bg-surface-container">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div className="max-w-2xl flex flex-col gap-3">
              <h1 className="font-headline text-display-lg-mobile sm:text-display-lg text-on-surface text-balance">
                Deterministic PR risk scores before you merge
              </h1>
              <p className="font-body text-body-md text-on-surface-variant text-pretty">
                Scores pull request diffs 0–100 for unsafe DB migrations, missing tests, leaked secrets, and API contract breaks—with zero required LLM calls and optional AI summaries.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <a
                href="#playground"
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-primary text-on-primary font-body text-label-lg border border-primary hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:opacity-90 transition-opacity duration-state-change ease-state-change whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                <span>Try Live Diff</span>
              </a>

              <a
                href="#setup-wizard"
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-surface-container text-on-surface font-body text-label-lg border border-outline hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:bg-surface-variant transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0"
              >
                <Terminal className="w-4 h-4 text-on-surface-variant" aria-hidden="true" />
                <span>Generate Workflow</span>
              </a>
            </div>
          </div>
        </section>

        {/* Primary Workspace (Split View) */}
        <section id="playground" className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
            <h2 className="font-headline text-headline-md text-on-surface">
              Interactive Diff Playground
            </h2>
            <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
              Last deterministic scan: {scanResult.latencyMs}ms · 0 LLM calls
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            <DiffPlayground
              activePreset={activePreset}
              rawDiff={rawDiff}
              isEditMode={isEditMode}
              adapter={wizardConfig.adapter}
              summary={scanResult.summary}
              onSelectPreset={handleSelectPreset}
              onChangeRawDiff={handleChangeRawDiff}
              onToggleEditMode={() => setIsEditMode((prev) => !prev)}
              onRunScan={handleRunScan}
            />

            <ScorecardPreview
              result={scanResult}
              threshold={wizardConfig.threshold}
              prNumber={currentPrNumber}
            />
          </div>
        </section>

        {/* Secondary Section: Repo Setup Wizard */}
        <SetupWizard
          config={wizardConfig}
          onChangeConfig={handleChangeWizardConfig}
        />
      </main>

      <footer className="border-t border-outline-variant bg-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-3">
          <span className="font-body text-body-sm text-on-surface-variant">
            PR Risk Scorer · Client-side deterministic diff analysis
          </span>
          <div className="flex items-center gap-4">
            <a
              href="#playground"
              className="font-body text-body-sm text-on-surface-variant hover:text-on-surface"
            >
              Playground
            </a>
            <a
              href="#setup-wizard"
              className="font-body text-body-sm text-on-surface-variant hover:text-on-surface"
            >
              Setup Wizard
            </a>
            <button
              type="button"
              onClick={() => setRulesModalOpen(true)}
              className="font-body text-body-sm text-on-surface-variant hover:text-on-surface cursor-pointer"
            >
              Rules
            </button>
          </div>
        </div>
      </footer>

      <RulesModal open={rulesModalOpen} onClose={() => setRulesModalOpen(false)} />
    </div>
  );
}
