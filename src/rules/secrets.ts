import type { Finding, ParsedDiff, RuleDefinition, StackAdapter } from '../types';

export const SECRET_RULES: RuleDefinition[] = [
  {
    rule: 'SEC-LEAK-001',
    category: 'secrets',
    title: 'Hardcoded Stripe live or restricted secret key',
    points: 12,
    severity: 'critical',
    summary: 'Matches sk_live_* and rk_live_* prefixes in added diff lines.',
  },
  {
    rule: 'SEC-LEAK-002',
    category: 'secrets',
    title: 'Hardcoded AWS access key ID',
    points: 12,
    severity: 'critical',
    summary: 'Matches AKIA* and ASIA* 20-character IAM access key identifiers.',
  },
  {
    rule: 'SEC-LEAK-003',
    category: 'secrets',
    title: 'Hardcoded webhook signing secret',
    points: 8,
    severity: 'critical',
    summary: 'Matches whsec_* signing secret tokens committed in plain text.',
  },
  {
    rule: 'SEC-LEAK-004',
    category: 'secrets',
    title: 'Embedded private key PEM block',
    points: 12,
    severity: 'critical',
    summary: 'Matches RSA, EC, DSA, or OpenSSH private key headers in source.',
  },
  {
    rule: 'SEC-LEAK-005',
    category: 'secrets',
    title: 'Hardcoded cloud or SaaS API token',
    points: 10,
    severity: 'critical',
    summary: 'Matches GitHub PATs (ghp_*, github_pat_*), Slack tokens (xox*), and Google API keys (AIza*).',
  },
  {
    rule: 'SEC-LEAK-006',
    category: 'secrets',
    title: 'Hardcoded JWT or high-entropy credential literal',
    points: 8,
    severity: 'high',
    summary: 'Flags JWT tokens and high-entropy assignments to secret/password/token fields.',
  },
];

interface SecretPattern {
  rule: string;
  title: string;
  points: number;
  severity: 'critical' | 'high';
  regex: RegExp;
  detail: (masked: string) => string;
  recommendation: string;
}

const SECRET_PATTERNS: SecretPattern[] = [
  {
    rule: 'SEC-LEAK-001',
    title: 'Hardcoded Stripe live secret key detected (sk_live_*)',
    points: 12,
    severity: 'critical',
    regex: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/,
    detail: (masked) => `Matched Stripe live secret key (${masked}) in added diff line.`,
    recommendation: 'Rotate this key immediately in Stripe Dashboard and reference process.env.STRIPE_SECRET_KEY.',
  },
  {
    rule: 'SEC-LEAK-002',
    title: 'Hardcoded AWS access key ID detected (AKIA*/ASIA*)',
    points: 12,
    severity: 'critical',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
    detail: (masked) => `Matched AWS IAM access key identifier (${masked}) in added diff line.`,
    recommendation: 'Revoke the IAM access key immediately and switch to short-lived OIDC or IAM role credentials.',
  },
  {
    rule: 'SEC-LEAK-003',
    title: 'Hardcoded webhook signing secret detected (whsec_*)',
    points: 8,
    severity: 'critical',
    regex: /\bwhsec_[A-Za-z0-9]{16,}\b/,
    detail: (masked) => `Matched webhook signing secret (${masked}) committed in plain text.`,
    recommendation: 'Rotate the webhook secret and inject it through GitHub Actions or your runtime secret store.',
  },
  {
    rule: 'SEC-LEAK-004',
    title: 'Private key PEM header detected in diff',
    points: 12,
    severity: 'critical',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/,
    detail: () => 'Matched an embedded private key block inside source control.',
    recommendation: 'Remove the key from git history, rotate the key pair, and load keys from a vault or secret manager.',
  },
  {
    rule: 'SEC-LEAK-005',
    title: 'Hardcoded SaaS or cloud API token detected',
    points: 10,
    severity: 'critical',
    regex: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{22,}|xox[baprs]-[A-Za-z0-9-]{16,}|AIza[0-9A-Za-z_-]{35})\b/,
    detail: (masked) => `Matched known high-privilege API token format (${masked}) in added diff line.`,
    recommendation: 'Revoke the exposed token immediately and replace it with an environment variable reference.',
  },
  {
    rule: 'SEC-LEAK-006',
    title: 'Hardcoded JWT token detected in source',
    points: 8,
    severity: 'high',
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
    detail: (masked) => `Matched hardcoded JSON Web Token (${masked}) in added diff line.`,
    recommendation: 'Avoid committing bearer tokens or fixture JWTs with valid signatures; generate ephemeral test tokens at runtime.',
  },
];

const CREDENTIAL_ASSIGN_RE =
  /(?:api[_-]?key|secret|password|auth[_-]?token|private[_-]?key|access[_-]?token)\s*[:=]\s*["'`]([A-Za-z0-9/+_=.-]{20,})["'`]/i;

const SAFE_ENV_REFERENCE_RE = /process\.env|import\.meta\.env|os\.getenv|env\(|\$\{\{|EXAMPLE|PLACEHOLDER|YOUR_/i;

function maskSecret(secret: string): string {
  return `${secret.slice(0, 8)}****${secret.slice(-4)}`;
}

const CREDENTIAL_ASSIGN_GLOBAL_RE =
  /((?:api[_-]?key|secret|password|auth[_-]?token|private[_-]?key|access[_-]?token)\s*[:=]\s*["'`])([A-Za-z0-9/+_=.-]{20,})(["'`])/gi;

export function redactSecrets(text: string): string {
  let sanitized = text;
  for (const pattern of SECRET_PATTERNS) {
    const globalRegex = new RegExp(pattern.regex.source, 'g');
    sanitized = sanitized.replace(globalRegex, (match) =>
      pattern.rule === 'SEC-LEAK-004' ? '[REDACTED PRIVATE KEY]' : maskSecret(match),
    );
  }
  return sanitized.replace(
    CREDENTIAL_ASSIGN_GLOBAL_RE,
    (_full, prefix: string, secret: string, quote: string) =>
      `${prefix}${maskSecret(secret)}${quote}`,
  );
}

function shannonEntropy(value: string): number {
  const counts = new Map<string, number>();
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  const len = value.length;
  for (const count of counts.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

export function evaluateSecretRules(parsed: ParsedDiff, _adapter: StackAdapter): Finding[] {
  const findings: Finding[] = [];
  const seen = new Set<string>();

  for (const file of parsed.files) {
    for (const added of file.addedLines) {
      const line = added.content;
      if (SAFE_ENV_REFERENCE_RE.test(line)) continue;

      let matchedKnownPattern = false;
      for (const pattern of SECRET_PATTERNS) {
        const match = pattern.regex.exec(line);
        if (!match) continue;
        matchedKnownPattern = true;
        const key = `${pattern.rule}:${file.path}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const masked = maskSecret(match[0]);
        findings.push({
          id: `${pattern.rule.toLowerCase()}-${file.path}-${added.lineNumber}`,
          rule: pattern.rule,
          category: 'secrets',
          severity: pattern.severity,
          tone: 'high',
          points: pattern.points,
          title: pattern.title,
          file: file.path,
          line: added.lineNumber,
          detail: pattern.detail(masked),
          recommendation: pattern.recommendation,
        });
      }

      if (matchedKnownPattern) continue;

      const assignMatch = CREDENTIAL_ASSIGN_RE.exec(line);
      if (assignMatch) {
        const literal = assignMatch[1];
        const entropy = shannonEntropy(literal);
        if (entropy >= 3.6) {
          findings.push({
            id: `sec-leak-006-${file.path}-${added.lineNumber}`,
            rule: 'SEC-LEAK-006',
            category: 'secrets',
            severity: 'high',
            tone: 'high',
            points: 8,
            title: 'High-entropy credential literal committed',
            file: file.path,
            line: added.lineNumber,
            detail: `Detected high-entropy secret literal (${maskSecret(literal)}, entropy ${entropy.toFixed(2)} bits/char).`,
            recommendation: 'Move credential material to environment secrets and rotate the exposed value.',
          });
        }
      }
    }
  }

  return findings;
}
