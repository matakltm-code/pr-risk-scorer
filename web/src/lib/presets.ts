import type { PresetKey, PresetSample } from './types';

export const PRESET_SAMPLES: PresetSample[] = [
  {
    key: 'migration',
    label: 'Unsafe Migration',
    prNumber: 418,
    description: 'Non-concurrent index, destructive column drop, missing tests, and breaking API response change.',
    diff: `diff --git a/migrations/0042_alter_orders.sql b/migrations/0042_alter_orders.sql
index 8a1f2c0..4d9e3b1 100644
--- a/migrations/0042_alter_orders.sql
+++ b/migrations/0042_alter_orders.sql
@@ -11,4 +11,5 @@ BEGIN;
-CREATE INDEX CONCURRENTLY idx_orders_user_id ON orders (user_id);
+CREATE INDEX idx_orders_tenant_status ON orders (tenant_id, status);
+ALTER TABLE orders DROP COLUMN legacy_checkout_ref;
 COMMIT;
diff --git a/src/api/v2/orders.ts b/src/api/v2/orders.ts
index 3b4c112..9a77e10 100644
--- a/src/api/v2/orders.ts
+++ b/src/api/v2/orders.ts
@@ -85,6 +85,5 @@ export async function getOrderSummary(req: Request) {
   return {
     id: order.id,
-    legacyCheckoutRef: order.legacy_checkout_ref,
     totalCents: order.total_cents
   };
 }`,
  },
  {
    key: 'tests',
    label: 'Missing Tests',
    prNumber: 421,
    description: 'Adds conditional pricing and throw path in billing service without unit or contract tests.',
    diff: `diff --git a/src/services/billing/invoiceCalculator.ts b/src/services/billing/invoiceCalculator.ts
index 1c90a22..7f22d19 100644
--- a/src/services/billing/invoiceCalculator.ts
+++ b/src/services/billing/invoiceCalculator.ts
@@ -22,3 +22,7 @@ export function calculateProratedTotal(planCents: number, daysUsed: number) {
-  return Math.round((planCents / 30) * daysUsed);
+  const discountMultiplier = daysUsed > 15 ? 0.9 : 1.0;
+  if (daysUsed <= 0) {
+    throw new Error("daysUsed must be positive");
+  }
+  return Math.round((planCents / 30) * daysUsed * discountMultiplier);
 }`,
  },
  {
    key: 'secret',
    label: 'Secret Leak',
    prNumber: 425,
    description: 'Commits a live payment secret key and webhook signing secret in plain text config.',
    diff: `diff --git a/config/stripe.ts b/config/stripe.ts
index 4421a09..f819c22 100644
--- a/config/stripe.ts
+++ b/config/stripe.ts
@@ -3,4 +3,5 @@ export const stripeConfig = {
-  apiKey: process.env.STRIPE_SECRET_KEY,
+  apiKey: "sk_live_51N9xK2eZvKYlo2C08x9QpLmT4vR",
+  webhookSecret: "whsec_9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d",
   apiVersion: "2024-06-20"
 };`,
  },
  {
    key: 'clean',
    label: 'Clean PR',
    prNumber: 429,
    description: 'Defensive utility guard paired with a focused unit test and zero risky patterns.',
    diff: `diff --git a/src/utils/formatCurrency.ts b/src/utils/formatCurrency.ts
index 2a91b04..5e18c33 100644
--- a/src/utils/formatCurrency.ts
+++ b/src/utils/formatCurrency.ts
@@ -1,4 +1,5 @@
 export function formatCurrency(cents: number, currency = "USD"): string {
+  if (!Number.isFinite(cents)) return "$0.00";
   return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
 }
diff --git a/tests/formatCurrency.test.ts b/tests/formatCurrency.test.ts
index 71c2d90..9b44a11 100644
--- a/tests/formatCurrency.test.ts
+++ b/tests/formatCurrency.test.ts
@@ -5,2 +5,5 @@ describe("formatCurrency", () => {
+  it("handles non-finite input safely", () => {
+    expect(formatCurrency(NaN)).toBe("$0.00");
+  });
 });`,
  },
];

export const PRESET_BY_KEY: Record<PresetKey, PresetSample> = {
  migration: PRESET_SAMPLES[0],
  tests: PRESET_SAMPLES[1],
  secret: PRESET_SAMPLES[2],
  clean: PRESET_SAMPLES[3],
};
