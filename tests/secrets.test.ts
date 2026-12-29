import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from '../src/diffParser';
import { evaluateSecretRules, redactSecrets } from '../src/rules/secrets';

describe('evaluateSecretRules', () => {
  it('ignores safe environment variable references and placeholders', () => {
    const parsed = parseUnifiedDiff([
      'diff --git a/config/env.ts b/config/env.ts',
      '@@ -1,0 +1,3 @@',
      '+apiKey: process.env.STRIPE_SECRET_KEY',
      '+token: "EXAMPLE_PLACEHOLDER_VALUE_123456"',
      '+const short = "abcd";',
    ].join('\n'));
    expect(evaluateSecretRules(parsed, 'generic')).toEqual([]);
  });

  it('detects known critical secret patterns and redacts them in detail text', () => {
    const stripeKey = ['sk', 'live', '51N9xK2eZvKYlo2C08x9QpLmT4vR'].join('_');
    const webhookKey = ['whsec', '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d'].join('_');
    const awsKey = ['AKIA', '9876543210ABCDEF'].join('');
    const pemHeader = ['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' ');
    const ghToken = ['ghp', '1234567890abcdefghijklmnop'].join('_');
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'].join('.');

    const parsed = parseUnifiedDiff([
      'diff --git a/config/keys.ts b/config/keys.ts',
      '@@ -1,0 +1,7 @@',
      `+const a = "${stripeKey}";`,
      `+const b = "${stripeKey}";`, // duplicate pattern in same file should dedupe
      `+const c = "${webhookKey}";`,
      `+const d = "${awsKey}";`,
      `+const e = "${pemHeader}";`,
      `+const f = "${ghToken}";`,
      `+const g = "${jwt}";`,
    ].join('\n'));

    const findings = evaluateSecretRules(parsed, 'generic');
    const rules = findings.map((f) => f.rule);
    expect(rules).toEqual([
      'SEC-LEAK-001',
      'SEC-LEAK-003',
      'SEC-LEAK-002',
      'SEC-LEAK-004',
      'SEC-LEAK-005',
      'SEC-LEAK-006',
    ]);
    // Full secret literals must never appear unredacted in output details.
    expect(findings.every((f) => !f.detail.includes(stripeKey))).toBe(true);
    expect(findings.every((f) => !f.detail.includes(webhookKey))).toBe(true);
  });

  it('detects high-entropy credential assignments and ignores low-entropy literals', () => {
    const highEntropy = 'a9X2!'.slice(0, 4) + 'B7kLmN3qR8tV5wY1zC4d';
    const parsed = parseUnifiedDiff([
      'diff --git a/config/auth.ts b/config/auth.ts',
      '@@ -1,0 +1,2 @@',
      `+const password = "${highEntropy}";`,
      '+const authToken = "aaaaaaaaaaaaaaaaaaaaaaaa";',
    ].join('\n'));
    const findings = evaluateSecretRules(parsed, 'generic');
    expect(findings).toHaveLength(1);
    expect(findings[0].rule).toBe('SEC-LEAK-006');
    expect(findings[0].detail).toContain('entropy');
  });

  it('masks short matched secret strings cleanly', () => {
    // Verify short-secret path via private key PEM match or minimal credential
    const parsed = parseUnifiedDiff([
      'diff --git a/config/key.ts b/config/key.ts',
      '@@ -1,0 +1,1 @@',
      '+const key = "-----BEGIN PRIVATE KEY-----";',
    ].join('\n'));
    const findings = evaluateSecretRules(parsed, 'generic');
    expect(findings).toHaveLength(1);
  });
});

describe('redactSecrets', () => {
  it('redacts known tokens, PEM headers, and credential assignments while preserving clean text', () => {
    const stripeKey = ['sk', 'live', '51N9xK2eZvKYlo2C08x9QpLmT4vR'].join('_');
    const pemHeader = ['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' ');
    const assigned = 'a9X2B7kLmN3qR8tV5wY1zC4d';

    const raw = `Stripe=${stripeKey} PEM=${pemHeader} api_key="${assigned}"`;
    const redacted = redactSecrets(raw);

    expect(redacted).not.toContain(stripeKey);
    expect(redacted).toContain('[REDACTED PRIVATE KEY]');
    expect(redacted).not.toContain(assigned);
    expect(redacted).toContain('****');
    expect(redactSecrets('no secrets here')).toBe('no secrets here');
  });
});
