import { runAction } from './actionCore';

runAction().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`PR Risk Scorer failed: ${message}`);
  process.exitCode = 1;
});
