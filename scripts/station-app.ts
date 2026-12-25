// Builds the station program into one exe: artifacts/station-app/chy-bude-efir-stanciya.exe.
// esbuild bundles it into a CommonJS file, Node's single executable application builder wraps that in node.exe,
// and the exe is switched to the Windows GUI subsystem so it runs without a console window.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { EXE_NAME } from '../src/station-app/update.ts';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'artifacts', 'station-app');
const bundle = join(out, 'app.cjs');
const exe = join(out, EXE_NAME);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [join(root, 'src/station-app/app.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  outfile: bundle,
  legalComments: 'none',
});

const config = join(out, 'sea-config.json');
writeFileSync(
  config,
  JSON.stringify({ main: 'app.cjs', output: EXE_NAME, disableExperimentalSEAWarning: true, useCodeCache: false }),
);
// Run from the output folder with bare names: the exe keeps the bundle's path, which would name this PC's folders.
execFileSync(process.execPath, ['--build-sea', 'sea-config.json'], { cwd: out, stdio: 'inherit' });

/** PE header: e_lfanew at 0x3C, then "PE\0\0" (4 bytes), the file header (20) and Subsystem at 68 into the optional header. */
const SUBSYSTEM_OFFSET = 4 + 20 + 68;
const WINDOWS_GUI = 2;
const image = readFileSync(exe);
const pe = image.readUInt32LE(0x3c);
if (image.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('not a PE file');
image.writeUInt16LE(WINDOWS_GUI, pe + SUBSYSTEM_OFFSET);
writeFileSync(exe, image);
rmSync(bundle);
rmSync(config);
console.log(`Built ${exe} (${(image.length / 1024 / 1024).toFixed(1)} MB)`);
