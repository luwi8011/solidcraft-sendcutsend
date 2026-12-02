// Where solidcraft-cli is: $SOLIDCRAFT_CLI, on PATH, or the copy `uvx solidcraft --version` downloads.
import { readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';

export async function findCli() {
  if (process.env.SOLIDCRAFT_CLI) return process.env.SOLIDCRAFT_CLI;
  try {
    execFileSync('solidcraft-cli', ['--version'], { stdio: 'ignore' });
    return 'solidcraft-cli';
  } catch {}
  const cache = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'solidcraft', 'cli');
  const versions = await readdir(cache).catch(() => []);
  const latest = versions.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
  if (latest) return join(cache, latest, 'solidcraft-cli');
  throw new Error('solidcraft-cli not found: set SOLIDCRAFT_CLI or run `uvx solidcraft --version` once');
}
