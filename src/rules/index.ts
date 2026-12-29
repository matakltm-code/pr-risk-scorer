import type { CategoryWeightConfig, RiskCategory, RuleDefinition } from '../types';
import { API_CONTRACT_RULES, evaluateApiContractRules } from './apiContracts';
import { evaluateMigrationRules, MIGRATION_RULES } from './migrations';
import { evaluateSecretRules, SECRET_RULES } from './secrets';
import { evaluateTestRules, TEST_RULES } from './tests';

export { evaluateApiContractRules, evaluateMigrationRules, evaluateSecretRules, evaluateTestRules };

export const CATEGORY_CONFIG: Record<RiskCategory, CategoryWeightConfig> = {
  migrations: {
    id: 'migrations',
    label: 'DB Migrations',
    max: 35,
    description: 'Detects table locks, missing CONCURRENTLY, DROP COLUMN/TABLE, table rewrites, and unindexed foreign keys.',
  },
  tests: {
    id: 'tests',
    label: 'Test Coverage',
    max: 25,
    description: 'Flags production route/service/model diffs lacking corresponding test file updates or introducing skipped tests.',
  },
  secrets: {
    id: 'secrets',
    label: 'Secret Hygiene',
    max: 20,
    description: 'Prefix and Shannon-entropy matching for Stripe keys, AWS tokens, private PEMs, webhook secrets, and JWTs.',
  },
  apiContracts: {
    id: 'apiContracts',
    label: 'API Contracts',
    max: 20,
    description: 'Catches removed routes, breaking response field deletions, HTTP status mutations, and unverified service shifts.',
  },
};

export const CATEGORY_ORDER: RiskCategory[] = ['migrations', 'tests', 'secrets', 'apiContracts'];

export const ALL_RULES: RuleDefinition[] = [
  ...MIGRATION_RULES,
  ...TEST_RULES,
  ...SECRET_RULES,
  ...API_CONTRACT_RULES,
];
