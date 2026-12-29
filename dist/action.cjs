"use strict";

// src/actionCore.ts
var import_node_child_process = require("node:child_process");
var import_node_fs = require("node:fs");

// src/diffParser.ts
var HUNK_HEADER_RE = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/;
var DIFF_GIT_RE = /^diff --git a\/(.+?)\s+b\/(.+)$/;
var DEFAULT_IGNORE_PATTERNS = [
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
  "composer.lock",
  "poetry.lock",
  "Cargo.lock",
  "go.sum",
  "vendor/**",
  "node_modules/**",
  "dist/**",
  "build/**",
  "**/*.min.js",
  "**/*.min.css",
  "**/*.generated.*",
  "**/*.snap"
];
function normalizePath(raw) {
  const trimmed = raw.trim();
  if (trimmed === "/dev/null") return trimmed;
  if (trimmed.startsWith("a/") || trimmed.startsWith("b/")) {
    return trimmed.slice(2);
  }
  return trimmed;
}
function globToRegExp(pattern) {
  const normalized = pattern.trim().replace(/^\/+/, "");
  let regex = "^";
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (ch === "*") {
      if (normalized[i + 1] === "*") {
        if (normalized[i + 2] === "/") {
          regex += "(?:.*/)?";
          i += 3;
        } else {
          regex += ".*";
          i += 2;
        }
      } else {
        regex += "[^/]*";
        i += 1;
      }
    } else if (ch === "?") {
      regex += "[^/]";
      i += 1;
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      regex += `\\${ch}`;
      i += 1;
    } else {
      regex += ch;
      i += 1;
    }
  }
  regex += "$";
  return new RegExp(regex, "i");
}
function shouldIgnorePath(filePath, patterns) {
  const normalized = filePath.replace(/\\/g, "/").replace(/^\.\//, "");
  return patterns.some((pattern) => globToRegExp(pattern).test(normalized));
}
function finalizeFile(file) {
  if (!file) return null;
  if (file.oldPath !== file.newPath && file.oldPath !== "/dev/null" && file.newPath !== "/dev/null") {
    file.isRenamed = true;
  }
  return file;
}
function parseUnifiedDiff(rawDiff) {
  const normalized = rawDiff.replace(/\r\n/g, "\n");
  const rawLines = normalized.split("\n");
  const files = [];
  let current = null;
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;
  const ensureFile = (fallbackPath = "patch.diff") => {
    if (!current) {
      current = {
        oldPath: fallbackPath,
        newPath: fallbackPath,
        path: fallbackPath,
        additions: 0,
        deletions: 0,
        isNewFile: false,
        isDeletedFile: false,
        isRenamed: false,
        isBinary: false,
        lines: [],
        addedLines: [],
        removedLines: []
      };
    }
    return current;
  };
  for (const line of rawLines) {
    const gitMatch = DIFF_GIT_RE.exec(line);
    if (gitMatch) {
      const done = finalizeFile(current);
      if (done) files.push(done);
      const oldPath = gitMatch[1];
      const newPath = gitMatch[2];
      current = {
        oldPath,
        newPath,
        path: newPath !== "/dev/null" ? newPath : oldPath,
        additions: 0,
        deletions: 0,
        isNewFile: false,
        isDeletedFile: false,
        isRenamed: false,
        isBinary: false,
        lines: [{ kind: "meta", content: line, oldLineNumber: null, newLineNumber: null }],
        addedLines: [],
        removedLines: []
      };
      inHunk = false;
      continue;
    }
    if (line.startsWith("new file mode")) {
      const file = ensureFile();
      file.isNewFile = true;
      file.lines.push({ kind: "meta", content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }
    if (line.startsWith("deleted file mode")) {
      const file = ensureFile();
      file.isDeletedFile = true;
      file.lines.push({ kind: "meta", content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }
    if (line.startsWith("rename from ") || line.startsWith("rename to ")) {
      const file = ensureFile();
      file.isRenamed = true;
      file.lines.push({ kind: "meta", content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }
    if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch")) {
      const file = ensureFile();
      file.isBinary = true;
      file.lines.push({ kind: "meta", content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }
    if (line.startsWith("index ") || line.startsWith("similarity index ")) {
      const file = ensureFile();
      file.lines.push({ kind: "meta", content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }
    if (line.startsWith("--- ")) {
      const file = ensureFile();
      const oldPath = normalizePath(line.slice(4));
      file.oldPath = oldPath;
      if (oldPath === "/dev/null") file.isNewFile = true;
      file.lines.push({ kind: "meta", content: line, oldLineNumber: null, newLineNumber: null });
      inHunk = false;
      continue;
    }
    if (line.startsWith("+++ ")) {
      const file = ensureFile();
      const newPath = normalizePath(line.slice(4));
      file.newPath = newPath;
      if (newPath === "/dev/null") {
        file.isDeletedFile = true;
      } else {
        file.path = newPath;
      }
      file.lines.push({ kind: "meta", content: line, oldLineNumber: null, newLineNumber: null });
      inHunk = false;
      continue;
    }
    const hunkMatch = HUNK_HEADER_RE.exec(line);
    if (hunkMatch) {
      const file = ensureFile();
      oldLine = Number.parseInt(hunkMatch[1], 10);
      newLine = Number.parseInt(hunkMatch[2], 10);
      inHunk = true;
      file.lines.push({ kind: "hunk", content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }
    if (line.length === 0 && !current && files.length === 0) {
      continue;
    }
    if (line.startsWith("+") && !line.startsWith("+++")) {
      const file = ensureFile();
      const lineNumber = inHunk ? newLine : file.additions + 1;
      file.additions += 1;
      file.addedLines.push({ content: line.slice(1), lineNumber });
      file.lines.push({
        kind: "add",
        content: line,
        oldLineNumber: null,
        newLineNumber: inHunk ? newLine : null
      });
      if (inHunk) newLine += 1;
      continue;
    }
    if (line.startsWith("-") && !line.startsWith("---")) {
      const file = ensureFile();
      const lineNumber = inHunk ? oldLine : file.deletions + 1;
      file.deletions += 1;
      file.removedLines.push({ content: line.slice(1), lineNumber });
      file.lines.push({
        kind: "del",
        content: line,
        oldLineNumber: inHunk ? oldLine : null,
        newLineNumber: null
      });
      if (inHunk) oldLine += 1;
      continue;
    }
    if (line.startsWith("\\ No newline at end of file")) {
      const file = ensureFile();
      file.lines.push({ kind: "meta", content: line, oldLineNumber: null, newLineNumber: null });
      continue;
    }
    if (current) {
      const diffLine = {
        kind: "context",
        content: line,
        oldLineNumber: inHunk ? oldLine : null,
        newLineNumber: inHunk ? newLine : null
      };
      current.lines.push(diffLine);
      if (inHunk) {
        oldLine += 1;
        newLine += 1;
      }
    }
  }
  const last = finalizeFile(current);
  if (last) files.push(last);
  const totalAdditions = files.reduce((acc, f) => acc + f.additions, 0);
  const totalDeletions = files.reduce((acc, f) => acc + f.deletions, 0);
  const fileCount = files.length;
  const summary = fileCount === 0 ? "0 files changed" : `${fileCount} ${fileCount === 1 ? "file" : "files"} changed (+${totalAdditions}, -${totalDeletions})`;
  return { files, totalAdditions, totalDeletions, summary };
}
function formatFileLocation(file, line) {
  return line !== null ? `${file}:${line}` : file;
}

// src/reporter.ts
var REPORT_MARKER = "<!-- pr-risk-scorer -->";
function gateSummary(score, threshold) {
  return score >= threshold ? `Merge Blocked (score \u2265 ${threshold})` : `Merge Allowed (score < ${threshold})`;
}
function formatScorecardMarkdown(result, threshold) {
  const gateText = gateSummary(result.score, threshold);
  const ignoredNote = result.ignoredFiles > 0 ? ` \xB7 **Ignored:** ${result.ignoredFiles}` : "";
  const lines = [
    REPORT_MARKER,
    `### PR Risk Scorecard: ${result.score}/100 \u2014 ${result.label}`,
    "",
    `**Merge gate:** ${gateText}  `,
    `**Adapter:** \`${result.adapter}\` \xB7 **Files:** ${result.summary}${ignoredNote} \xB7 **LLM calls:** 0`
  ];
  if (result.escalation) {
    lines.push(
      `> **Note:** Base weighted score ${result.escalation.baseScore}/100 escalated to ${result.escalation.escalatedScore}/100 \u2014 ${result.escalation.reason}.`
    );
  }
  lines.push(
    "",
    "| Category | Score | Weight | Findings |",
    "| :--- | ---: | ---: | ---: |",
    ...result.breakdown.map(
      (b) => `| ${b.label} | ${b.score} | ${b.max} | ${b.findingCount} |`
    ),
    ""
  );
  if (result.findings.length === 0) {
    lines.push("No deterministic risk rules triggered.");
  } else {
    lines.push("#### Deterministic Findings", "");
    for (const f of result.findings) {
      const location = formatFileLocation(f.file, f.line);
      lines.push(
        `- **[+${f.points} pts]** \`${f.rule}\` (\`${location}\`) \u2014 **${f.title}**`,
        `  - ${f.detail}`,
        `  - *Recommendation:* ${f.recommendation}`
      );
    }
  }
  return lines.join("\n");
}
function formatStepSummaryMarkdown(result, threshold) {
  const gateText = gateSummary(result.score, threshold);
  const ignoredNote = result.ignoredFiles > 0 ? ` (${result.ignoredFiles} ignored)` : "";
  const lines = [
    `## PR Risk Scorer: ${result.score}/100 \u2014 ${result.label}`,
    "",
    `**Gate:** ${gateText} | **Findings:** ${result.findings.length} | **Files:** ${result.summary}${ignoredNote} | **Adapter:** \`${result.adapter}\``
  ];
  if (result.escalation) {
    lines.push(
      `> Base score ${result.escalation.baseScore}/100 escalated to ${result.escalation.escalatedScore}/100 (${result.escalation.reason}).`
    );
  }
  lines.push(
    "",
    "| Category | Score | Weight | Findings |",
    "| :--- | ---: | ---: | ---: |",
    ...result.breakdown.map(
      (b) => `| ${b.label} | ${b.score} | ${b.max} | ${b.findingCount} |`
    )
  );
  return lines.join("\n");
}

// src/rules/secrets.ts
var SECRET_RULES = [
  {
    rule: "SEC-LEAK-001",
    category: "secrets",
    title: "Hardcoded Stripe live or restricted secret key",
    points: 12,
    severity: "critical",
    summary: "Matches sk_live_* and rk_live_* prefixes in added diff lines."
  },
  {
    rule: "SEC-LEAK-002",
    category: "secrets",
    title: "Hardcoded AWS access key ID",
    points: 12,
    severity: "critical",
    summary: "Matches AKIA* and ASIA* 20-character IAM access key identifiers."
  },
  {
    rule: "SEC-LEAK-003",
    category: "secrets",
    title: "Hardcoded webhook signing secret",
    points: 8,
    severity: "critical",
    summary: "Matches whsec_* signing secret tokens committed in plain text."
  },
  {
    rule: "SEC-LEAK-004",
    category: "secrets",
    title: "Embedded private key PEM block",
    points: 12,
    severity: "critical",
    summary: "Matches RSA, EC, DSA, or OpenSSH private key headers in source."
  },
  {
    rule: "SEC-LEAK-005",
    category: "secrets",
    title: "Hardcoded cloud or SaaS API token",
    points: 10,
    severity: "critical",
    summary: "Matches GitHub PATs (ghp_*, github_pat_*), Slack tokens (xox*), and Google API keys (AIza*)."
  },
  {
    rule: "SEC-LEAK-006",
    category: "secrets",
    title: "Hardcoded JWT or high-entropy credential literal",
    points: 8,
    severity: "high",
    summary: "Flags JWT tokens and high-entropy assignments to secret/password/token fields."
  }
];
var SECRET_PATTERNS = [
  {
    rule: "SEC-LEAK-001",
    title: "Hardcoded Stripe live secret key detected (sk_live_*)",
    points: 12,
    severity: "critical",
    regex: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/,
    detail: (masked) => `Matched Stripe live secret key (${masked}) in added diff line.`,
    recommendation: "Rotate this key immediately in Stripe Dashboard and reference process.env.STRIPE_SECRET_KEY."
  },
  {
    rule: "SEC-LEAK-002",
    title: "Hardcoded AWS access key ID detected (AKIA*/ASIA*)",
    points: 12,
    severity: "critical",
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
    detail: (masked) => `Matched AWS IAM access key identifier (${masked}) in added diff line.`,
    recommendation: "Revoke the IAM access key immediately and switch to short-lived OIDC or IAM role credentials."
  },
  {
    rule: "SEC-LEAK-003",
    title: "Hardcoded webhook signing secret detected (whsec_*)",
    points: 8,
    severity: "critical",
    regex: /\bwhsec_[A-Za-z0-9]{16,}\b/,
    detail: (masked) => `Matched webhook signing secret (${masked}) committed in plain text.`,
    recommendation: "Rotate the webhook secret and inject it through GitHub Actions or your runtime secret store."
  },
  {
    rule: "SEC-LEAK-004",
    title: "Private key PEM header detected in diff",
    points: 12,
    severity: "critical",
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/,
    detail: () => "Matched an embedded private key block inside source control.",
    recommendation: "Remove the key from git history, rotate the key pair, and load keys from a vault or secret manager."
  },
  {
    rule: "SEC-LEAK-005",
    title: "Hardcoded SaaS or cloud API token detected",
    points: 10,
    severity: "critical",
    regex: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{22,}|xox[baprs]-[A-Za-z0-9-]{16,}|AIza[0-9A-Za-z_-]{35})\b/,
    detail: (masked) => `Matched known high-privilege API token format (${masked}) in added diff line.`,
    recommendation: "Revoke the exposed token immediately and replace it with an environment variable reference."
  },
  {
    rule: "SEC-LEAK-006",
    title: "Hardcoded JWT token detected in source",
    points: 8,
    severity: "high",
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
    detail: (masked) => `Matched hardcoded JSON Web Token (${masked}) in added diff line.`,
    recommendation: "Avoid committing bearer tokens or fixture JWTs with valid signatures; generate ephemeral test tokens at runtime."
  }
];
var CREDENTIAL_ASSIGN_RE = /(?:api[_-]?key|secret|password|auth[_-]?token|private[_-]?key|access[_-]?token)\s*[:=]\s*["'`]([A-Za-z0-9/+_=.-]{20,})["'`]/i;
var SAFE_ENV_REFERENCE_RE = /process\.env|import\.meta\.env|os\.getenv|env\(|\$\{\{|EXAMPLE|PLACEHOLDER|YOUR_/i;
function maskSecret(secret) {
  return `${secret.slice(0, 8)}****${secret.slice(-4)}`;
}
var CREDENTIAL_ASSIGN_GLOBAL_RE = /((?:api[_-]?key|secret|password|auth[_-]?token|private[_-]?key|access[_-]?token)\s*[:=]\s*["'`])([A-Za-z0-9/+_=.-]{20,})(["'`])/gi;
function redactSecrets(text) {
  let sanitized = text;
  for (const pattern of SECRET_PATTERNS) {
    const globalRegex = new RegExp(pattern.regex.source, "g");
    sanitized = sanitized.replace(
      globalRegex,
      (match) => pattern.rule === "SEC-LEAK-004" ? "[REDACTED PRIVATE KEY]" : maskSecret(match)
    );
  }
  return sanitized.replace(
    CREDENTIAL_ASSIGN_GLOBAL_RE,
    (_full, prefix, secret, quote) => `${prefix}${maskSecret(secret)}${quote}`
  );
}
function shannonEntropy(value) {
  const counts = /* @__PURE__ */ new Map();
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
function evaluateSecretRules(parsed, _adapter) {
  const findings = [];
  const seen = /* @__PURE__ */ new Set();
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
          category: "secrets",
          severity: pattern.severity,
          tone: "high",
          points: pattern.points,
          title: pattern.title,
          file: file.path,
          line: added.lineNumber,
          detail: pattern.detail(masked),
          recommendation: pattern.recommendation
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
            rule: "SEC-LEAK-006",
            category: "secrets",
            severity: "high",
            tone: "high",
            points: 8,
            title: "High-entropy credential literal committed",
            file: file.path,
            line: added.lineNumber,
            detail: `Detected high-entropy secret literal (${maskSecret(literal)}, entropy ${entropy.toFixed(2)} bits/char).`,
            recommendation: "Move credential material to environment secrets and rotate the exposed value."
          });
        }
      }
    }
  }
  return findings;
}

// src/rules/apiContracts.ts
var API_CONTRACT_RULES = [
  {
    rule: "API-CTR-001",
    category: "apiContracts",
    title: "HTTP route or OpenAPI endpoint removed",
    points: 20,
    severity: "high",
    summary: "Flags removed router definitions or OpenAPI path entries in API files."
  },
  {
    rule: "API-CTR-002",
    category: "apiContracts",
    title: "Breaking response field removal",
    points: 20,
    severity: "high",
    summary: "Catches removed JSON response keys or exported interface properties inside API/handler diffs."
  },
  {
    rule: "API-CTR-003",
    category: "apiContracts",
    title: "Unverified return behavior shift on exported function",
    points: 18,
    severity: "medium",
    summary: "Flags modified calculation/throw semantics in exported service functions lacking contract tests."
  },
  {
    rule: "API-CTR-004",
    category: "apiContracts",
    title: "HTTP status code mutation in handler",
    points: 10,
    severity: "medium",
    summary: "Detects changes to explicit HTTP response status codes (res.status / status:)."
  }
];
function isApiSurfaceFile(file, adapter) {
  const lower = file.path.toLowerCase();
  if (/(^|\/)(api|routes?|controllers?|handlers?|openapi|schemas?|dto)\//.test(lower)) return true;
  if (/openapi\.(yaml|yml|json)$/.test(lower)) return true;
  if (adapter === "python" && /(routers?|views?|endpoints?)\.py$/.test(lower)) return true;
  return false;
}
function isServiceOrExportedFile(file) {
  const lower = file.path.toLowerCase();
  return /(^|\/)(services?|domain|billing|core)\//.test(lower);
}
function isTestFilePresent(parsed) {
  return parsed.files.some((f) => {
    const lower = f.path.toLowerCase();
    return /(^|\/)(tests?|specs?|__tests__)\//.test(lower) || /\.(test|spec)\.[a-z0-9]+$/.test(lower) || /(^|\/)test_[^/]+\.py$/.test(lower);
  });
}
var ROUTE_LINE_RE = /\b(?:router|app|Route)\s*(?:\.|::)(?:get|post|put|patch|delete)\s*\(\s*["'`]([^"'`]+)["'`]/i;
var OBJECT_KEY_RE = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*[^,;]+[,;]?\s*$/;
var STATUS_CODE_RE = /\b(?:res\.status|response\s*\(\s*.*status|status_code\s*=|status\s*:)\s*\(?(\d{3})/i;
var EXPORTED_FN_HEADER_RE = /\b(?:export\s+(?:async\s+)?function|def\s+\w+\s*\(|public\s+function\s+\w+\s*\()/;
var RETURN_OR_THROW_RE = /\b(?:return\s+|throw\s+new\s+|raise\s+)/;
function evaluateApiContractRules(parsed, adapter) {
  const findings = [];
  const hasTests = isTestFilePresent(parsed);
  for (const file of parsed.files) {
    const lower = file.path.toLowerCase();
    if (/(^|\/)(tests?|specs?|__tests__|config|migrations?)\//.test(lower)) continue;
    const apiSurface = isApiSurfaceFile(file, adapter);
    const serviceSurface = isServiceOrExportedFile(file);
    if (apiSurface) {
      const addedText = file.addedLines.map((l) => l.content).join("\n");
      for (const removed of file.removedLines) {
        const routeMatch = ROUTE_LINE_RE.exec(removed.content);
        if (routeMatch && !addedText.includes(routeMatch[1])) {
          findings.push({
            id: `api-ctr-001-${file.path}-${removed.lineNumber}`,
            rule: "API-CTR-001",
            category: "apiContracts",
            severity: "high",
            tone: "high",
            points: 20,
            title: `Removed API route (${routeMatch[1]})`,
            file: file.path,
            line: removed.lineNumber,
            detail: `Endpoint "${routeMatch[1]}" was removed without an obvious replacement in the same file.`,
            recommendation: "Deprecate the route with a Sunset header before deleting it, or bump the API version."
          });
          break;
        }
      }
      const addedKeys = /* @__PURE__ */ new Set();
      for (const added of file.addedLines) {
        const keyMatch = OBJECT_KEY_RE.exec(added.content);
        if (keyMatch) addedKeys.add(keyMatch[1]);
      }
      for (const removed of file.removedLines) {
        const keyMatch = OBJECT_KEY_RE.exec(removed.content);
        if (!keyMatch) continue;
        const fieldName = keyMatch[1];
        if (fieldName === "status" || fieldName === "headers" || addedKeys.has(fieldName)) continue;
        findings.push({
          id: `api-ctr-002-${file.path}-${removed.lineNumber}`,
          rule: "API-CTR-002",
          category: "apiContracts",
          severity: "high",
          tone: "medium",
          points: 20,
          title: `Breaking response field removal (${fieldName})`,
          file: file.path,
          line: removed.lineNumber,
          detail: `Removed response key "${fieldName}" from ${file.path} without a deprecation window or replacement key.`,
          recommendation: "Keep the field marked deprecated during the migration window, or release under a new API version."
        });
        break;
      }
      const oldStatus = file.removedLines.map((r) => ({ line: r.lineNumber, code: STATUS_CODE_RE.exec(r.content)?.[1] })).find((x) => x.code);
      const newStatus = file.addedLines.map((a) => ({ line: a.lineNumber, code: STATUS_CODE_RE.exec(a.content)?.[1] })).find((x) => x.code);
      if (oldStatus?.code && newStatus?.code && oldStatus.code !== newStatus.code) {
        findings.push({
          id: `api-ctr-004-${file.path}-${newStatus.line}`,
          rule: "API-CTR-004",
          category: "apiContracts",
          severity: "medium",
          tone: "medium",
          points: 10,
          title: `HTTP status code changed (${oldStatus.code} \u2192 ${newStatus.code})`,
          file: file.path,
          line: newStatus.line,
          detail: `Response status code mutated from ${oldStatus.code} to ${newStatus.code}, which may break client retry or error handling logic.`,
          recommendation: "Confirm client SDKs and contract tests expect the updated HTTP status code."
        });
      }
    }
    if (!apiSurface && serviceSurface && !hasTests) {
      const hasExportedHeader = file.lines.some((l) => EXPORTED_FN_HEADER_RE.test(l.content));
      const addedReturn = file.addedLines.find((l) => RETURN_OR_THROW_RE.test(l.content));
      const changedReturn = file.removedLines.some((l) => RETURN_OR_THROW_RE.test(l.content)) && addedReturn !== void 0;
      if (hasExportedHeader && changedReturn) {
        findings.push({
          id: `api-ctr-003-${file.path}`,
          rule: "API-CTR-003",
          category: "apiContracts",
          severity: "medium",
          tone: "medium",
          points: 18,
          title: "Unverified return behavior shift in exported service",
          file: file.path,
          line: addedReturn.lineNumber,
          detail: `Modified return value calculation or error contract in ${file.path} with no accompanying contract or unit test assertions.`,
          recommendation: "Verify caller expectations and add contract assertions covering the updated return behavior."
        });
      }
    }
  }
  return findings;
}

// src/rules/migrations.ts
var MIGRATION_RULES = [
  {
    rule: "DB-MIG-001",
    category: "migrations",
    title: "Blocking index creation without CONCURRENTLY",
    points: 20,
    severity: "high",
    summary: "CREATE INDEX without CONCURRENTLY acquires a SHARE lock blocking concurrent writes."
  },
  {
    rule: "DB-MIG-002",
    category: "migrations",
    title: "Destructive column/table drop or truncate",
    points: 15,
    severity: "high",
    summary: "Flags DROP COLUMN, DROP TABLE, TRUNCATE, Schema::dropIfExists, and op.drop_column/table."
  },
  {
    rule: "DB-MIG-003",
    category: "migrations",
    title: "Table rewrite or non-null column without default",
    points: 12,
    severity: "medium",
    summary: "Detects ALTER TABLE column type changes or NOT NULL additions lacking a default value."
  },
  {
    rule: "DB-MIG-004",
    category: "migrations",
    title: "Unindexed foreign key constraint",
    points: 10,
    severity: "medium",
    summary: "Flags newly added foreign key REFERENCES without a matching index in the same migration."
  }
];
function isMigrationFile(path, adapter) {
  const lower = path.toLowerCase();
  if (/(^|\/)(migrations?|migrate|db\/migrate|schema)(\/|$)/.test(lower)) return true;
  if (lower.endsWith(".sql")) return true;
  if (adapter === "python" && (lower.includes("alembic/") || lower.includes("versions/"))) return true;
  return false;
}
var NON_CONCURRENT_INDEX_RE = /\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?!CONCURRENTLY\b)(?:IF\s+NOT\s+EXISTS\s+)?\w+/i;
var DESTRUCTIVE_SQL_RE = /\b(?:DROP\s+(?:COLUMN|TABLE)|TRUNCATE\s+TABLE)\b/i;
var LARAVEL_DESTRUCTIVE_RE = /(?:->dropColumn\s*\(|Schema::drop(?:IfExists)?\s*\()/;
var ALEMBIC_DESTRUCTIVE_RE = /\bop\.drop_(?:column|table)\s*\(/;
var ALTER_REWRITE_RE = /\bALTER\s+TABLE\s+\S+\s+(?:ALTER\s+COLUMN\s+\S+\s+(?:TYPE|SET\s+DATA\s+TYPE)|ADD\s+(?:COLUMN\s+)?\S+\s+[^;\n]*\bNOT\s+NULL\b(?!.*\bDEFAULT\b))/i;
var FOREIGN_KEY_RE = /\bREFERENCES\s+[a-zA-Z_]\w*\s*\(/i;
var CREATE_INDEX_RE = /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b/i;
function evaluateMigrationRules(parsed, adapter) {
  const findings = [];
  for (const file of parsed.files) {
    const looksLikeMigration = isMigrationFile(file.path, adapter);
    const hasSqlStatements = file.addedLines.some(
      (l) => /\b(CREATE\s+(?:UNIQUE\s+)?INDEX|ALTER\s+TABLE|DROP\s+(?:COLUMN|TABLE)|TRUNCATE\s+TABLE)\b/i.test(l.content) || LARAVEL_DESTRUCTIVE_RE.test(l.content) || ALEMBIC_DESTRUCTIVE_RE.test(l.content)
    );
    if (!looksLikeMigration && !hasSqlStatements) continue;
    let flaggedIndex = false;
    let flaggedDrop = false;
    let flaggedRewrite = false;
    let flaggedFk = false;
    const hasIndexAdded = file.addedLines.some((l) => CREATE_INDEX_RE.test(l.content));
    for (const added of file.addedLines) {
      const text = added.content.trim();
      if (!text || text.startsWith("--") || text.startsWith("//") || text.startsWith("#")) {
        continue;
      }
      if (!flaggedIndex && NON_CONCURRENT_INDEX_RE.test(text)) {
        flaggedIndex = true;
        findings.push({
          id: `db-mig-001-${file.path}-${added.lineNumber}`,
          rule: "DB-MIG-001",
          category: "migrations",
          severity: "high",
          tone: "high",
          points: 20,
          title: "Blocking index creation without CONCURRENTLY",
          file: file.path,
          line: added.lineNumber,
          detail: `Detected non-concurrent index statement "${text.slice(0, 72)}". CREATE INDEX acquires a SHARE lock that blocks writes on active tables.`,
          recommendation: "Use CREATE INDEX CONCURRENTLY outside an explicit transaction block to avoid write downtime."
        });
      }
      if (!flaggedDrop && (DESTRUCTIVE_SQL_RE.test(text) || LARAVEL_DESTRUCTIVE_RE.test(text) || ALEMBIC_DESTRUCTIVE_RE.test(text))) {
        flaggedDrop = true;
        findings.push({
          id: `db-mig-002-${file.path}-${added.lineNumber}`,
          rule: "DB-MIG-002",
          category: "migrations",
          severity: "high",
          tone: "high",
          points: 15,
          title: "Destructive column or table drop in migration",
          file: file.path,
          line: added.lineNumber,
          detail: `Detected destructive DDL statement "${text.slice(0, 72)}". Dropping columns or tables in the same deploy as application code breaks rolling releases.`,
          recommendation: "Follow expand-and-contract: stop reading/writing the column first, deploy, then drop it in a follow-up migration."
        });
      }
      if (!flaggedRewrite && ALTER_REWRITE_RE.test(text)) {
        flaggedRewrite = true;
        findings.push({
          id: `db-mig-003-${file.path}-${added.lineNumber}`,
          rule: "DB-MIG-003",
          category: "migrations",
          severity: "medium",
          tone: "medium",
          points: 12,
          title: "Potential table rewrite or NOT NULL column without default",
          file: file.path,
          line: added.lineNumber,
          detail: `Statement "${text.slice(0, 72)}" may acquire an ACCESS EXCLUSIVE lock or fail against existing rows.`,
          recommendation: "Add nullable columns first, backfill in batches, then apply NOT NULL constraints with NOT VALID + VALIDATE."
        });
      }
      if (!flaggedFk && FOREIGN_KEY_RE.test(text) && !hasIndexAdded) {
        flaggedFk = true;
        findings.push({
          id: `db-mig-004-${file.path}-${added.lineNumber}`,
          rule: "DB-MIG-004",
          category: "migrations",
          severity: "medium",
          tone: "medium",
          points: 10,
          title: "Foreign key added without accompanying index",
          file: file.path,
          line: added.lineNumber,
          detail: `Line references a parent table without an index definition in the same migration diff.`,
          recommendation: "Add a concurrent index on the referencing column to prevent sequential scans on cascading deletes and joins."
        });
      }
    }
  }
  return findings;
}

// src/rules/tests.ts
var TEST_RULES = [
  {
    rule: "TEST-COV-001",
    category: "tests",
    title: "Production source changed without test diff",
    points: 23,
    severity: "medium",
    summary: "Flags API/route/controller changes (+23) or general service/lib changes (+15) lacking matching test files."
  },
  {
    rule: "TEST-COV-002",
    category: "tests",
    title: "New branching or error path without unit tests",
    points: 10,
    severity: "high",
    summary: "Detects newly added conditionals or thrown exceptions in untested production diffs."
  },
  {
    rule: "TEST-COV-003",
    category: "tests",
    title: "Test cases skipped or disabled",
    points: 8,
    severity: "medium",
    summary: "Flags newly added .skip(), xit(), or pytest.mark.skip directives in test suites."
  }
];
function isTestFile(path, adapter) {
  const lower = path.toLowerCase();
  if (/(^|\/)(tests?|specs?|__tests__)\//.test(lower)) return true;
  if (/\.(test|spec)\.[a-z0-9]+$/.test(lower)) return true;
  if (lower.endsWith("_test.go") || lower.endsWith("test.php")) return true;
  if (adapter === "laravel" && /(^|\/)(feature|unit)\/.*\.php$/.test(lower)) return true;
  if (/(^|\/)test_[^/]+\.py$/.test(lower)) return true;
  return false;
}
function isProductionSourceFile(path, adapter) {
  if (isTestFile(path, adapter)) return false;
  const lower = path.toLowerCase();
  if (lower.endsWith(".md") || lower.endsWith(".sql") || lower.endsWith(".json") || lower.endsWith(".yml") || lower.endsWith(".yaml") || lower.endsWith(".css") || lower.endsWith(".lock") || /(^|\/)(config|docs|\.github|migrations?)\//.test(lower)) {
    return false;
  }
  return /(^|\/)(src|app|lib|services?|controllers?|routes?|handlers?|models?|pages?)\//.test(lower);
}
function isCriticalSurface(file) {
  return /(^|\/)(api|routes?|controllers?|handlers?)\//i.test(file.path);
}
var BRANCHING_OR_THROW_RE = /\b(?:if\s*\(|else\s+if\s*\(|switch\s*\(|throw\s+new\s+|raise\s+\w+Error|throw\s+new\s+\\)/;
var SKIPPED_TEST_RE = /\b(?:it\.skip|test\.skip|describe\.skip|xit|xdescribe|pytest\.mark\.skip|markTestSkipped)\s*\(/;
function evaluateTestRules(parsed, adapter) {
  const findings = [];
  const testFiles = parsed.files.filter((f) => isTestFile(f.path, adapter));
  const productionFiles = parsed.files.filter((f) => isProductionSourceFile(f.path, adapter));
  for (const tf of testFiles) {
    for (const added of tf.addedLines) {
      if (SKIPPED_TEST_RE.test(added.content)) {
        findings.push({
          id: `test-cov-003-${tf.path}-${added.lineNumber}`,
          rule: "TEST-COV-003",
          category: "tests",
          severity: "medium",
          tone: "medium",
          points: 8,
          title: "Test case skipped or disabled in diff",
          file: tf.path,
          line: added.lineNumber,
          detail: `Added skipped test marker "${added.content.trim().slice(0, 64)}" which reduces regression coverage.`,
          recommendation: "Fix the failing assertion or document a tracked issue instead of committing a skipped test."
        });
        break;
      }
    }
  }
  if (productionFiles.length === 0 || testFiles.length > 0) {
    return findings;
  }
  const primaryFile = productionFiles.find((f) => isCriticalSurface(f)) ?? productionFiles[0];
  const critical = isCriticalSurface(primaryFile);
  const firstAddedLine = primaryFile.addedLines[0]?.lineNumber ?? primaryFile.removedLines[0]?.lineNumber ?? null;
  findings.push({
    id: `test-cov-001-${primaryFile.path}`,
    rule: "TEST-COV-001",
    category: "tests",
    severity: critical ? "medium" : "medium",
    tone: "medium",
    points: critical ? 23 : 15,
    title: critical ? "Modified API handler without accompanying test diff" : "Production service modified without accompanying test diff",
    file: primaryFile.path,
    line: firstAddedLine,
    detail: `${primaryFile.path} changed ${primaryFile.additions} added and ${primaryFile.deletions} removed lines, with 0 matching test files updated in this PR.`,
    recommendation: "Add or update a targeted unit or integration test covering the changed code paths."
  });
  for (const file of productionFiles) {
    const branchMatch = file.addedLines.find((l) => BRANCHING_OR_THROW_RE.test(l.content));
    if (branchMatch) {
      findings.push({
        id: `test-cov-002-${file.path}-${branchMatch.lineNumber}`,
        rule: "TEST-COV-002",
        category: "tests",
        severity: "high",
        tone: "high",
        points: 10,
        title: "New branching or error path without unit tests",
        file: file.path,
        line: branchMatch.lineNumber,
        detail: `Added conditional or error handling "${branchMatch.content.trim().slice(0, 72)}" without verifying both happy and failure paths in tests.`,
        recommendation: "Add assertions covering the new branch condition and any thrown exception."
      });
      break;
    }
  }
  return findings;
}

// src/rules/index.ts
var CATEGORY_CONFIG = {
  migrations: {
    id: "migrations",
    label: "DB Migrations",
    max: 35,
    description: "Detects table locks, missing CONCURRENTLY, DROP COLUMN/TABLE, table rewrites, and unindexed foreign keys."
  },
  tests: {
    id: "tests",
    label: "Test Coverage",
    max: 25,
    description: "Flags production route/service/model diffs lacking corresponding test file updates or introducing skipped tests."
  },
  secrets: {
    id: "secrets",
    label: "Secret Hygiene",
    max: 20,
    description: "Prefix and Shannon-entropy matching for Stripe keys, AWS tokens, private PEMs, webhook secrets, and JWTs."
  },
  apiContracts: {
    id: "apiContracts",
    label: "API Contracts",
    max: 20,
    description: "Catches removed routes, breaking response field deletions, HTTP status mutations, and unverified service shifts."
  }
};
var CATEGORY_ORDER = ["migrations", "tests", "secrets", "apiContracts"];
var ALL_RULES = [
  ...MIGRATION_RULES,
  ...TEST_RULES,
  ...SECRET_RULES,
  ...API_CONTRACT_RULES
];

// src/scorer.ts
function categoryTone(score, max) {
  if (score === 0 || max === 0) return "low";
  const ratio = score / max;
  if (ratio >= 0.7) return "high";
  if (ratio >= 0.35) return "medium";
  return "low";
}
function overallTone(score) {
  if (score >= 70) return "high";
  if (score >= 40) return "medium";
  return "low";
}
function overallLabel(tone) {
  if (tone === "high") return "High Risk";
  if (tone === "medium") return "Medium Risk";
  return "Low Risk";
}
function resolveSingleWeight(value, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return Math.round(value);
}
function resolveWeights(overrides) {
  return {
    migrations: resolveSingleWeight(overrides?.migrations, CATEGORY_CONFIG.migrations.max),
    tests: resolveSingleWeight(overrides?.tests, CATEGORY_CONFIG.tests.max),
    secrets: resolveSingleWeight(overrides?.secrets, CATEGORY_CONFIG.secrets.max),
    apiContracts: resolveSingleWeight(overrides?.apiContracts, CATEGORY_CONFIG.apiContracts.max)
  };
}
function sortFindings(findings) {
  const severityRank = {
    critical: 4,
    high: 3,
    medium: 2,
    low: 1
  };
  return [...findings].sort((a, b) => {
    const rankDiff = severityRank[b.severity] - severityRank[a.severity];
    if (rankDiff !== 0) return rankDiff;
    return b.points - a.points;
  });
}
function scoreDiff(rawDiff, adapter = "generic", options) {
  const start = performance.now();
  const parsed = parseUnifiedDiff(rawDiff);
  const weights = resolveWeights(options?.weights);
  const ignorePatterns = options?.ignore ? [...DEFAULT_IGNORE_PATTERNS, ...options.ignore] : DEFAULT_IGNORE_PATTERNS;
  const scannableFiles = parsed.files.filter(
    (file) => !file.isBinary && !shouldIgnorePath(file.path, ignorePatterns)
  );
  const ignoredFiles = parsed.files.length - scannableFiles.length;
  const scannableDiff = {
    files: scannableFiles,
    totalAdditions: scannableFiles.reduce((acc, f) => acc + f.additions, 0),
    totalDeletions: scannableFiles.reduce((acc, f) => acc + f.deletions, 0),
    summary: parsed.summary
  };
  const rawFindings = [
    ...evaluateMigrationRules(scannableDiff, adapter),
    ...evaluateTestRules(scannableDiff, adapter),
    ...evaluateSecretRules(scannableDiff, adapter),
    ...evaluateApiContractRules(scannableDiff, adapter)
  ];
  const findings = sortFindings(rawFindings);
  const breakdown = CATEGORY_ORDER.map((categoryId) => {
    const config = CATEGORY_CONFIG[categoryId];
    const max = weights[categoryId];
    const catFindings = findings.filter((f) => f.category === categoryId);
    const rawScore = catFindings.reduce((sum, f) => sum + f.points, 0);
    const score2 = Math.min(max, rawScore);
    return {
      id: categoryId,
      label: config.label,
      score: score2,
      rawScore,
      max,
      tone: categoryTone(score2, max),
      findingCount: catFindings.length
    };
  });
  const baseScore = Math.min(
    100,
    breakdown.reduce((sum, item) => sum + item.score, 0)
  );
  const criticalSecrets = findings.filter(
    (f) => f.category === "secrets" && f.severity === "critical"
  );
  let escalation = null;
  let score = baseScore;
  if (criticalSecrets.length > 0) {
    const floor = criticalSecrets.length >= 2 ? 92 : 85;
    if (baseScore < floor) {
      score = floor;
      escalation = {
        reason: criticalSecrets.length >= 2 ? `Critical secret policy (${criticalSecrets.length} live secrets detected)` : "Critical secret policy (live secret detected)",
        baseScore,
        escalatedScore: floor
      };
    }
  }
  const end = performance.now();
  const latencyMs = Math.max(0.1, Number((end - start).toFixed(1)));
  const tone = overallTone(score);
  return {
    score,
    baseScore,
    tone,
    label: overallLabel(tone),
    escalation,
    breakdown,
    findings,
    filesChanged: parsed.files.length,
    ignoredFiles,
    additions: parsed.totalAdditions,
    deletions: parsed.totalDeletions,
    summary: parsed.summary,
    latencyMs,
    adapter
  };
}

// src/actionCore.ts
var VALID_ADAPTERS = /* @__PURE__ */ new Set(["generic", "typescript", "laravel", "python"]);
var VALID_CATEGORIES = ["migrations", "tests", "secrets", "apiContracts"];
var AI_SUMMARY_TIMEOUT_MS = 8e3;
function readInput(name, fallback) {
  const key = `INPUT_${name.toUpperCase().replace(/-/g, "_")}`;
  const value = process.env[key];
  return value && value.trim().length > 0 ? value.trim() : fallback;
}
function parseAdapter(raw) {
  const normalized = raw.toLowerCase();
  return VALID_ADAPTERS.has(normalized) ? normalized : "generic";
}
function parseThreshold(raw) {
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) return 70;
  return Math.max(0, Math.min(100, parsed));
}
function loadRepoConfig(configPath) {
  if (!(0, import_node_fs.existsSync)(configPath)) return {};
  try {
    const raw = JSON.parse((0, import_node_fs.readFileSync)(configPath, "utf8"));
    const config = {};
    if (typeof raw.failAbove === "number" && Number.isFinite(raw.failAbove)) {
      config.failAbove = Math.max(0, Math.min(100, Math.round(raw.failAbove)));
    }
    if (raw.weights && typeof raw.weights === "object" && !Array.isArray(raw.weights)) {
      const weights = {};
      const rawWeights = raw.weights;
      for (const category of VALID_CATEGORIES) {
        const value = rawWeights[category];
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
          weights[category] = Math.round(value);
        }
      }
      config.weights = weights;
    }
    if (Array.isArray(raw.ignore)) {
      config.ignore = raw.ignore.filter(
        (item) => typeof item === "string" && item.trim().length > 0
      );
    }
    return config;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`Ignoring invalid config at ${configPath}: ${message}`);
    return {};
  }
}
function loadPullRequestEvent() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath || !(0, import_node_fs.existsSync)(eventPath)) {
    console.log("No GITHUB_EVENT_PATH payload found; falling back to local git diff.");
    return null;
  }
  try {
    return JSON.parse((0, import_node_fs.readFileSync)(eventPath, "utf8"));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`Failed to parse GITHUB_EVENT_PATH (${eventPath}): ${message}`);
    return null;
  }
}
function runGitDiff(args) {
  return (0, import_node_child_process.execFileSync)("git", ["diff", "--unified=3", ...args], {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024
  });
}
function getDiff(event) {
  const baseSha = event?.pull_request?.base?.sha;
  const headSha = event?.pull_request?.head?.sha;
  if (baseSha && headSha) {
    try {
      console.log(`Computing PR diff for ${baseSha.slice(0, 7)}...${headSha.slice(0, 7)}`);
      return runGitDiff([`${baseSha}...${headSha}`]);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`PR range diff failed (${message}); trying HEAD~1..HEAD fallback.`);
    }
  }
  try {
    return runGitDiff(["HEAD~1", "HEAD"]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Unable to compute git diff (${message}). Ensure actions/checkout uses fetch-depth: 0.`
    );
  }
}
async function generateOptionalAiSummary(result, timeoutMs = AI_SUMMARY_TIMEOUT_MS) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const summaryPrompt = [
    "Write a concise 2-sentence engineering summary of these deterministic PR risk findings.",
    "Do not change or contradict the score.",
    `Score: ${result.score}/100 (${result.label})`,
    ...result.findings.map((f) => {
      const location = redactSecrets(`${f.file}${f.line ? `:${f.line}` : ""}`);
      const title = redactSecrets(f.title);
      const detail = redactSecrets(f.detail);
      return `- ${f.rule} (${location}): ${title} \u2014 ${detail}`;
    })
  ].join("\n");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: summaryPrompt }] }],
          generationConfig: { maxOutputTokens: 160, temperature: 0.2 }
        }),
        signal: controller.signal
      }
    );
    if (!response.ok) {
      console.warn(`Optional AI summary skipped (HTTP ${response.status}).`);
      return null;
    }
    const data = await response.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return text || null;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`Optional AI summary skipped: ${message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
async function readApiError(res) {
  try {
    const text = (await res.text()).trim();
    return text ? ` \u2014 ${text.slice(0, 240)}` : "";
  } catch {
    return "";
  }
}
async function findExistingCommentId(repo, prNumber, headers) {
  let page = 1;
  while (true) {
    const listUrl = `https://api.github.com/repos/${repo}/issues/${prNumber}/comments?per_page=100&page=${page}`;
    const existingRes = await fetch(listUrl, { headers });
    if (!existingRes.ok) {
      const detail = await readApiError(existingRes);
      throw new Error(
        `Failed to list PR #${prNumber} comments (HTTP ${existingRes.status}${detail}). Verify pull-requests: write permission.`
      );
    }
    const comments = await existingRes.json();
    const existing = comments.find((c) => c.body?.includes(REPORT_MARKER));
    if (existing) return existing.id;
    if (comments.length < 100) return null;
    page += 1;
  }
}
async function upsertPrComment(prNumber, body, token) {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token) {
    console.warn("Skipping PR comment: neither github-token input nor GITHUB_TOKEN env var is set.");
    return;
  }
  if (!repo) {
    console.warn("Skipping PR comment: GITHUB_REPOSITORY is not set.");
    return;
  }
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  const markedBody = body.includes(REPORT_MARKER) ? body : `${REPORT_MARKER}
${body}`;
  const existingId = await findExistingCommentId(repo, prNumber, headers);
  if (existingId !== null) {
    const updateUrl = `https://api.github.com/repos/${repo}/issues/comments/${existingId}`;
    const res2 = await fetch(updateUrl, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ body: markedBody })
    });
    if (!res2.ok) {
      const detail = await readApiError(res2);
      throw new Error(
        `Failed to update PR comment #${existingId} on PR #${prNumber} (HTTP ${res2.status}${detail}).`
      );
    }
    console.log(`Updated PR scorecard comment #${existingId} on PR #${prNumber}.`);
    return;
  }
  const createUrl = `https://api.github.com/repos/${repo}/issues/${prNumber}/comments`;
  const res = await fetch(createUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({ body: markedBody })
  });
  if (!res.ok) {
    const detail = await readApiError(res);
    throw new Error(
      `Failed to create PR comment on PR #${prNumber} (HTTP ${res.status}${detail}). Verify pull-requests: write permission.`
    );
  }
  const created = await res.json();
  console.log(`Created PR scorecard comment${created.id ? ` #${created.id}` : ""} on PR #${prNumber}.`);
}
function writeOutputs(outputs) {
  const outputFile = process.env.GITHUB_OUTPUT;
  if (!outputFile) return;
  for (const [key, value] of Object.entries(outputs)) {
    const delimiter = `EOF_${key.toUpperCase().replace(/-/g, "_")}`;
    (0, import_node_fs.appendFileSync)(outputFile, `${key}<<${delimiter}
${value}
${delimiter}
`, "utf8");
  }
}
async function runAction() {
  const adapter = parseAdapter(readInput("adapter", "generic"));
  const configPath = readInput("config-path", ".pr-risk.json");
  const config = loadRepoConfig(configPath);
  const explicitThreshold = process.env.INPUT_FAIL_ABOVE?.trim();
  const threshold = explicitThreshold ? parseThreshold(explicitThreshold) : config.failAbove ?? 70;
  const thresholdSource = explicitThreshold ? "fail-above input" : config.failAbove !== void 0 ? configPath : "default";
  console.log(`Using merge-gate threshold ${threshold}/100 (source: ${thresholdSource}).`);
  const shouldComment = readInput("comment-on-pr", "true").toLowerCase() === "true";
  const useAiSummary = readInput("ai-summary", "false").toLowerCase() === "true";
  const githubToken = readInput("github-token", "") || process.env.GITHUB_TOKEN?.trim() || "";
  const event = loadPullRequestEvent();
  const diff = getDiff(event);
  const result = scoreDiff(diff, adapter, {
    weights: config.weights,
    ignore: config.ignore
  });
  const blocked = result.score >= threshold;
  let markdown = formatScorecardMarkdown(result, threshold);
  let stepSummary = formatStepSummaryMarkdown(result, threshold);
  if (useAiSummary) {
    const aiSummary = await generateOptionalAiSummary(result);
    if (aiSummary) {
      markdown = `${markdown}

#### Optional AI Summary

${aiSummary}`;
      stepSummary = `${stepSummary}

#### Optional AI Summary

${aiSummary}`;
    }
  }
  writeOutputs({
    score: String(result.score),
    "risk-level": result.label,
    blocked: String(blocked),
    "findings-count": String(result.findings.length),
    markdown
  });
  if (process.env.GITHUB_STEP_SUMMARY) {
    (0, import_node_fs.appendFileSync)(process.env.GITHUB_STEP_SUMMARY, `${stepSummary}
`, "utf8");
  }
  const prNumber = event?.pull_request?.number ?? event?.number;
  if (shouldComment) {
    if (prNumber) {
      await upsertPrComment(prNumber, markdown, githubToken);
    } else {
      console.log("Skipping PR comment: event payload has no pull request number.");
    }
  }
  console.log(markdown);
  if (blocked) {
    process.exitCode = 1;
  }
}

// src/action.ts
runAction().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`PR Risk Scorer failed: ${message}`);
  process.exitCode = 1;
});
