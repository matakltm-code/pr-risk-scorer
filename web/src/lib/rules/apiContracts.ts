import type { DiffFile, Finding, ParsedDiff, RuleDefinition, StackAdapter } from '../types';

export const API_CONTRACT_RULES: RuleDefinition[] = [
  {
    rule: 'API-CTR-001',
    category: 'apiContracts',
    title: 'HTTP route or OpenAPI endpoint removed',
    points: 20,
    severity: 'high',
    summary: 'Flags removed router definitions or OpenAPI path entries in API files.',
  },
  {
    rule: 'API-CTR-002',
    category: 'apiContracts',
    title: 'Breaking response field removal',
    points: 20,
    severity: 'high',
    summary: 'Catches removed JSON response keys or exported interface properties inside API/handler diffs.',
  },
  {
    rule: 'API-CTR-003',
    category: 'apiContracts',
    title: 'Unverified return behavior shift on exported function',
    points: 18,
    severity: 'medium',
    summary: 'Flags modified calculation/throw semantics in exported service functions lacking contract tests.',
  },
  {
    rule: 'API-CTR-004',
    category: 'apiContracts',
    title: 'HTTP status code mutation in handler',
    points: 10,
    severity: 'medium',
    summary: 'Detects changes to explicit HTTP response status codes (res.status / status:).',
  },
];

function isApiSurfaceFile(file: DiffFile, adapter: StackAdapter): boolean {
  const lower = file.path.toLowerCase();
  if (/(^|\/)(api|routes?|controllers?|handlers?|openapi|schemas?|dto)\//.test(lower)) return true;
  if (/openapi\.(yaml|yml|json)$/.test(lower)) return true;
  if (adapter === 'laravel' && lower.includes('routes/')) return true;
  if (adapter === 'python' && /(routers?|views?|endpoints?)\.py$/.test(lower)) return true;
  return false;
}

function isServiceOrExportedFile(file: DiffFile): boolean {
  const lower = file.path.toLowerCase();
  return /(^|\/)(services?|domain|billing|core)\//.test(lower);
}

function isTestFilePresent(parsed: ParsedDiff): boolean {
  return parsed.files.some((f) => {
    const lower = f.path.toLowerCase();
    return (
      /(^|\/)(tests?|specs?|__tests__)\//.test(lower) ||
      /\.(test|spec)\.[a-z0-9]+$/.test(lower) ||
      /(^|\/)test_[^/]+\.py$/.test(lower)
    );
  });
}

const ROUTE_LINE_RE = /\b(?:router|app|Route)\s*(?:\.|::)(?:get|post|put|patch|delete)\s*\(\s*["'`]([^"'`]+)["'`]/i;
const OBJECT_KEY_RE = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*[^,;]+[,;]?\s*$/;
const STATUS_CODE_RE = /\b(?:res\.status|response\s*\(\s*.*status|status_code\s*=|status\s*:)\s*\(?(\d{3})/i;
const EXPORTED_FN_HEADER_RE = /\b(?:export\s+(?:async\s+)?function|def\s+\w+\s*\(|public\s+function\s+\w+\s*\()/;
const RETURN_OR_THROW_RE = /\b(?:return\s+|throw\s+new\s+|raise\s+)/;

export function evaluateApiContractRules(parsed: ParsedDiff, adapter: StackAdapter): Finding[] {
  const findings: Finding[] = [];
  const hasTests = isTestFilePresent(parsed);

  for (const file of parsed.files) {
    const lower = file.path.toLowerCase();
    if (/(^|\/)(tests?|specs?|__tests__|config|migrations?)\//.test(lower)) continue;

    const apiSurface = isApiSurfaceFile(file, adapter);
    const serviceSurface = isServiceOrExportedFile(file);

    if (apiSurface) {
      // Check removed HTTP routes
      const addedText = file.addedLines.map((l) => l.content).join('\n');
      for (const removed of file.removedLines) {
        const routeMatch = ROUTE_LINE_RE.exec(removed.content);
        if (routeMatch && !addedText.includes(routeMatch[1])) {
          findings.push({
            id: `api-ctr-001-${file.path}-${removed.lineNumber}`,
            rule: 'API-CTR-001',
            category: 'apiContracts',
            severity: 'high',
            tone: 'high',
            points: 20,
            title: `Removed API route (${routeMatch[1]})`,
            file: file.path,
            line: removed.lineNumber,
            detail: `Endpoint "${routeMatch[1]}" was removed without an obvious replacement in the same file.`,
            recommendation: 'Deprecate the route with a Sunset header before deleting it, or bump the API version.',
          });
          break;
        }
      }

      // Check removed response/contract fields
      const addedKeys = new Set<string>();
      for (const added of file.addedLines) {
        const keyMatch = OBJECT_KEY_RE.exec(added.content);
        if (keyMatch) addedKeys.add(keyMatch[1]);
      }

      for (const removed of file.removedLines) {
        const keyMatch = OBJECT_KEY_RE.exec(removed.content);
        if (!keyMatch) continue;
        const fieldName = keyMatch[1];
        if (fieldName === 'status' || fieldName === 'headers' || addedKeys.has(fieldName)) continue;

        findings.push({
          id: `api-ctr-002-${file.path}-${removed.lineNumber}`,
          rule: 'API-CTR-002',
          category: 'apiContracts',
          severity: 'high',
          tone: 'medium',
          points: 20,
          title: `Breaking response field removal (${fieldName})`,
          file: file.path,
          line: removed.lineNumber,
          detail: `Removed response key "${fieldName}" from ${file.path} without a deprecation window or replacement key.`,
          recommendation: 'Keep the field marked deprecated during the migration window, or release under a new API version.',
        });
        break;
      }

      // Check HTTP status code mutation
      const oldStatus = file.removedLines
        .map((r) => ({ line: r.lineNumber, code: STATUS_CODE_RE.exec(r.content)?.[1] }))
        .find((x) => x.code);
      const newStatus = file.addedLines
        .map((a) => ({ line: a.lineNumber, code: STATUS_CODE_RE.exec(a.content)?.[1] }))
        .find((x) => x.code);
      if (oldStatus?.code && newStatus?.code && oldStatus.code !== newStatus.code) {
        findings.push({
          id: `api-ctr-004-${file.path}-${newStatus.line}`,
          rule: 'API-CTR-004',
          category: 'apiContracts',
          severity: 'medium',
          tone: 'medium',
          points: 10,
          title: `HTTP status code changed (${oldStatus.code} → ${newStatus.code})`,
          file: file.path,
          line: newStatus.line,
          detail: `Response status code mutated from ${oldStatus.code} to ${newStatus.code}, which may break client retry or error handling logic.`,
          recommendation: 'Confirm client SDKs and contract tests expect the updated HTTP status code.',
        });
      }
    }

    // Check unverified exported service return/throw shifts when tests are missing
    if (!apiSurface && serviceSurface && !hasTests) {
      const hasExportedHeader = file.lines.some((l) => EXPORTED_FN_HEADER_RE.test(l.content));
      const changedReturn =
        file.removedLines.some((l) => RETURN_OR_THROW_RE.test(l.content)) &&
        file.addedLines.some((l) => RETURN_OR_THROW_RE.test(l.content));

      if (hasExportedHeader && changedReturn) {
        const line = file.addedLines.find((l) => RETURN_OR_THROW_RE.test(l.content))?.lineNumber ?? null;
        findings.push({
          id: `api-ctr-003-${file.path}`,
          rule: 'API-CTR-003',
          category: 'apiContracts',
          severity: 'medium',
          tone: 'medium',
          points: 18,
          title: 'Unverified return behavior shift in exported service',
          file: file.path,
          line,
          detail: `Modified return value calculation or error contract in ${file.path} with no accompanying contract or unit test assertions.`,
          recommendation: 'Verify caller expectations and add contract assertions covering the updated return behavior.',
        });
      }
    }
  }

  return findings;
}
