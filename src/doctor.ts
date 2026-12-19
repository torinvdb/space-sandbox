// `space-sandbox doctor`: checks that this machine can run every command, and says how
// to fix each problem it finds.

import { accessSync, constants, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bakeGlobe } from './core/globe.ts';
import { DEFAULTS } from './recipe.ts';
import { hashGlobe } from './store.ts';

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
  /** What to do when the check fails. */
  fix?: string;
  /** A failed optional check does not fail the doctor run. */
  optional?: boolean;
}

// The installed package runs compiled JavaScript and needs Node 22. Running the
// TypeScript sources directly, as in a clone, needs type stripping from 22.18.
const FROM_SOURCE = import.meta.url.endsWith('.ts');
const MIN_NODE: [number, number] = FROM_SOURCE ? [22, 18] : [22, 0];

function nodeCheck(): Check {
  const [major, minor] = process.versions.node.split('.').map(Number);
  const ok = major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
  return {
    name: 'node',
    ok,
    detail: `Node ${process.versions.node}`,
    fix: ok ? undefined : `Install Node ${MIN_NODE.join('.')} or newer from https://nodejs.org`,
  };
}

function filesCheck(): Check {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const missing = ['viewer/index.html', 'viewer/ground.html', 'recipes/temperate.json'].filter((p) => !existsSync(resolve(root, p)));
  return {
    name: 'files',
    ok: missing.length === 0,
    detail: missing.length ? `Missing: ${missing.join(', ')}` : 'Viewer and example recipes present',
    fix: missing.length ? 'Reinstall the package, or run from a full clone of the repository.' : undefined,
  };
}

function writeCheck(out: string): Check {
  try {
    mkdirSync(out, { recursive: true });
    accessSync(out, constants.W_OK);
    return { name: 'output', ok: true, detail: `${resolve(out)} is writable` };
  } catch (err) {
    return { name: 'output', ok: false, detail: (err as Error).message, fix: `Run from a folder you can write to, or pass --out <dir>.` };
  }
}

function bakeCheck(): Check {
  const started = Date.now();
  const a = hashGlobe(bakeGlobe(DEFAULTS, 16)).height;
  const b = hashGlobe(bakeGlobe(DEFAULTS, 16)).height;
  const ms = Date.now() - started;
  return {
    name: 'bake',
    ok: a === b,
    detail: a === b ? `Two small bakes match (${ms} ms)` : 'Two bakes of the same recipe differ',
    fix: a === b ? undefined : 'This is a determinism bug. Report it with the output of `space-sandbox doctor --json`.',
  };
}

function portCheck(port: number): Promise<Check> {
  return new Promise((done) => {
    const server = createServer();
    server.once('error', () => done({
      name: 'port', ok: false, optional: true, detail: `Port ${port} is in use`,
      fix: `Pass another port to the viewer: planet view --port ${port + 1}`,
    }));
    server.listen(port, '127.0.0.1', () => server.close(() => done({ name: 'port', ok: true, detail: `Port ${port} is free for the viewer` })));
  });
}

function playwrightCheck(): Check {
  const require = createRequire(import.meta.url);
  try {
    require.resolve('playwright', { paths: [process.cwd()] });
    return { name: 'playwright', ok: true, optional: true, detail: 'Found. `space-sandbox shot` can render pictures with no window.' };
  } catch {
    return {
      name: 'playwright', ok: false, optional: true, detail: 'Not installed. Only `space-sandbox shot` needs it.',
      fix: 'npm install --no-save playwright && npx playwright install chromium',
    };
  }
}

export async function runDoctor(out: string, port: number): Promise<{ ok: boolean; checks: Check[]; note: string }> {
  const checks = [nodeCheck(), filesCheck(), writeCheck(out), bakeCheck(), await portCheck(port), playwrightCheck()];
  return {
    ok: checks.every((c) => c.ok || c.optional),
    checks,
    note: 'The viewer runs in your browser and needs WebGPU: a current Chrome, Edge or Safari, or Firefox on Windows. The viewer page says so if WebGPU is missing.',
  };
}
