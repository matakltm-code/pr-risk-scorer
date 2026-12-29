import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const SHARED_FILES = [
  'types.ts',
  'diffParser.ts',
  'scorer.ts',
  'reporter.ts',
  'rules/index.ts',
  'rules/migrations.ts',
  'rules/tests.ts',
  'rules/secrets.ts',
  'rules/apiContracts.ts',
];

const checkOnly = process.argv.includes('--check');
const srcRoot = resolve(process.cwd(), 'src');
const webRoot = resolve(process.cwd(), 'web/src/lib');

const drifted = [];

for (const rel of SHARED_FILES) {
  const from = resolve(srcRoot, rel);
  const to = resolve(webRoot, rel);

  if (checkOnly) {
    const srcContent = readFileSync(from, 'utf8').replace(/\r\n/g, '\n');
    let webContent = '';
    try {
      webContent = readFileSync(to, 'utf8').replace(/\r\n/g, '\n');
    } catch {
      drifted.push(`${rel} (missing in web/src/lib)`);
      continue;
    }
    if (srcContent !== webContent) {
      drifted.push(rel);
    }
  } else {
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
}

if (checkOnly) {
  if (drifted.length > 0) {
    console.error('Deterministic engine drift detected between src/ and web/src/lib/:');
    for (const file of drifted) {
      console.error(`  - ${file}`);
    }
    console.error('Run "npm run sync:engine" to synchronize.');
    process.exit(1);
  }
  console.log(`Engine parity OK (${SHARED_FILES.length} shared modules match).`);
} else {
  console.log(`Synced ${SHARED_FILES.length} shared modules from src/ to web/src/lib/.`);
}
