import { useEffect, useState } from 'react';
import { Menu, ShieldCheck, X } from 'lucide-react';

interface HeaderProps {
  onOpenRules: () => void;
}

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
      />
    </svg>
  );
}

export function Header({ onOpenRules }: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  const handleOpenRulesMobile = () => {
    setMobileMenuOpen(false);
    onOpenRules();
  };

  return (
    <header className="sticky top-0 z-30 bg-surface-container border-b border-outline-variant">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <a
          href="#"
          onClick={() => setMobileMenuOpen(false)}
          className="flex items-center gap-2.5 text-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary rounded-sm whitespace-nowrap shrink-0"
        >
          <span
            className="w-7 h-7 rounded bg-primary text-on-primary flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <ShieldCheck className="w-4 h-4" strokeWidth={2} />
          </span>
          <span className="font-headline text-title-sm text-on-surface">
            PR Risk Scorer
          </span>
          <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded-sm bg-surface-container-low border border-outline-variant font-mono text-mono-sm text-on-surface-variant tabular-nums">
            v1.0
          </span>
        </a>

        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
          <a
            href="#playground"
            className="font-body text-label-md text-on-surface hover:text-primary transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0"
          >
            Playground
          </a>
          <a
            href="#setup-wizard"
            className="font-body text-label-md text-on-surface-variant hover:text-on-surface transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0"
          >
            Setup Wizard
          </a>
          <button
            type="button"
            onClick={onOpenRules}
            className="font-body text-label-md text-on-surface-variant hover:text-on-surface transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0 cursor-pointer"
          >
            Rules
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <a
            href="https://github.com/matakltm-code/pr-risk-scorer"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-surface-container text-on-surface font-body text-label-md border border-outline hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0"
          >
            <GitHubIcon className="text-on-surface" />
            <span>View on GitHub</span>
          </a>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded bg-surface-container text-on-surface border border-outline hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary transition-colors duration-state-change ease-state-change"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-outline-variant bg-surface-container px-4 py-3 flex flex-col gap-1"
        >
          <a
            href="#playground"
            onClick={() => setMobileMenuOpen(false)}
            className="px-3 py-2.5 rounded font-body text-label-lg text-on-surface hover:bg-surface-container-low transition-colors duration-state-change ease-state-change"
          >
            Playground
          </a>
          <a
            href="#setup-wizard"
            onClick={() => setMobileMenuOpen(false)}
            className="px-3 py-2.5 rounded font-body text-label-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low transition-colors duration-state-change ease-state-change"
          >
            Setup Wizard
          </a>
          <button
            type="button"
            onClick={handleOpenRulesMobile}
            className="text-left px-3 py-2.5 rounded font-body text-label-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low transition-colors duration-state-change ease-state-change cursor-pointer"
          >
            Rules
          </button>
          <a
            href="https://github.com/matakltm-code/pr-risk-scorer"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setMobileMenuOpen(false)}
            className="mt-2 inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded bg-surface-container-low text-on-surface font-body text-label-md border border-outline"
          >
            <GitHubIcon className="text-on-surface" />
            <span>View on GitHub</span>
          </a>
        </nav>
      )}
    </header>
  );
}
