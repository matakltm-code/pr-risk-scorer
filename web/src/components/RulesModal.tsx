import { useEffect } from 'react';
import { X } from 'lucide-react';
import { ALL_RULES, CATEGORY_CONFIG, CATEGORY_ORDER } from '../lib/rules';

interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

export function RulesModal({ open, onClose }: RulesModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-on-surface/40 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-3xl max-h-[85vh] rounded-md bg-surface-container border border-outline-variant overflow-hidden flex flex-col">
        <header className="px-5 py-3.5 bg-surface-container-low border-b border-outline-variant flex items-center justify-between gap-3 shrink-0">
          <h2
            id="rules-modal-title"
            className="font-headline text-headline-md text-on-surface"
          >
            Deterministic Scoring Ruleset
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules dialog"
            className="inline-flex items-center justify-center w-8 h-8 rounded bg-surface-container text-on-surface-variant border border-outline-variant hover:text-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="p-5 overflow-y-auto flex flex-col gap-5">
          {/* Category Weights */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {CATEGORY_ORDER.map((id) => {
              const cat = CATEGORY_CONFIG[id];
              return (
                <div
                  key={cat.id}
                  className="p-3.5 rounded border border-outline-variant bg-surface flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-body text-title-sm text-on-surface">
                      {cat.label}
                    </span>
                    <span className="font-mono text-mono-sm text-primary tabular-nums whitespace-nowrap">
                      Max {cat.max} pts
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {cat.description}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Exact Rule Table */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-body text-title-sm text-on-surface">
                Active Rule Definitions
              </h3>
              <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                {ALL_RULES.length} rules · Critical secret floor: 85 / 92
              </span>
            </div>

            <div className="overflow-x-auto rounded border border-outline-variant">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th className="px-3 py-2 font-body text-label-md text-on-surface-variant whitespace-nowrap">
                      Rule ID
                    </th>
                    <th className="px-3 py-2 font-body text-label-md text-on-surface-variant">
                      Description
                    </th>
                    <th className="px-3 py-2 font-body text-label-md text-on-surface-variant whitespace-nowrap">
                      Severity
                    </th>
                    <th className="px-3 py-2 font-body text-label-md text-on-surface-variant text-right whitespace-nowrap">
                      Points
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant bg-surface-container">
                  {ALL_RULES.map((rule) => (
                    <tr key={rule.rule}>
                      <td className="px-3 py-2.5 font-mono text-mono-sm text-primary whitespace-nowrap align-top">
                        {rule.rule}
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <div className="font-body text-label-md text-on-surface">
                          {rule.title}
                        </div>
                        <div className="font-body text-body-sm text-on-surface-variant">
                          {rule.summary}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-mono-sm text-on-surface-variant whitespace-nowrap align-top">
                        {rule.severity}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-mono-sm text-on-surface tabular-nums text-right whitespace-nowrap align-top">
                        +{rule.points}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
