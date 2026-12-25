// Updates from the program's GitHub Releases: a newer release's exe is downloaded next to the running one, checked
// against the SHA-256 digest GitHub lists for it, and swapped in by a short cmd script once this process exits.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

export const VERSION = '0.1.0';
/** The public repository the exe is released from. */
export const UPDATE_REPO = 'Kirsan23/chy-bude-efir-station';
export const EXE_NAME = 'chy-bude-efir-stanciya.exe';

/** 1.10.0 is newer than 1.9.3; anything that is not x.y.z is never newer. */
export function isNewer(tag: string, current: string = VERSION): boolean {
  const parse = (value: string) => value.replace(/^v/, '').split('.').map(Number);
  const [a, b] = [parse(tag), parse(current)];
  if (a.length !== 3 || a.some((part) => !Number.isInteger(part))) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}

const SWAP_SCRIPT = 'update-station.cmd';

/**
 * Swaps the files once this process lets go of the exe (up to about 30 tries, a second apart) and starts the result.
 * Only bare ASCII names and the script's own folder: cmd misreads a Cyrillic user name written into the file.
 * `ping` is the pause, since `timeout` refuses to run without a console.
 */
export const swapScript = (exe: string = EXE_NAME): string =>
  [
    '@echo off',
    'cd /d "%~dp0"',
    'for /l %%i in (1,1,30) do (',
    '  ping -n 2 127.0.0.1 >nul',
    `  move /y "${exe}.new" "${exe}" >nul 2>nul`,
    `  if not exist "${exe}.new" goto run`,
    ')',
    ':run',
    `start "" "${exe}" --background --updated`,
    'del "%~f0"',
    '',
  ].join('\r\n');

interface Release {
  tag_name?: string;
  assets?: Array<{ name?: string; browser_download_url?: string; digest?: string }>;
}

/** What the page shows about updates; installs one when this is the packaged exe. */
export async function checkForUpdate(send: typeof fetch = fetch): Promise<string> {
  if (!UPDATE_REPO) return '';
  const response = await send(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'chy-bude-efir-station' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) return '';
  const release = (await response.json()) as Release;
  const tag = release.tag_name ?? '';
  if (!isNewer(tag)) return 'остання версія';
  const asset = release.assets?.find((item) => item.name === EXE_NAME);
  const digest = asset?.digest?.startsWith('sha256:') ? asset.digest.slice(7) : '';
  // Only the packaged exe replaces itself; `node app.ts` during development just reports the release.
  if (!asset?.browser_download_url || !digest || basename(process.execPath).toLowerCase() !== EXE_NAME)
    return `є версія ${tag}`;
  const download = await send(asset.browser_download_url, { signal: AbortSignal.timeout(300_000) });
  if (!download.ok) return `є версія ${tag}`;
  const bytes = Buffer.from(await download.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== digest.toLowerCase()) return `є версія ${tag}`;
  const folder = dirname(process.execPath);
  await writeFile(join(folder, `${EXE_NAME}.new`), bytes);
  await writeFile(join(folder, SWAP_SCRIPT), swapScript());
  // The leading dot: Windows can be set not to look for bare names in the current folder.
  spawn('cmd.exe', ['/d', '/c', `.\\${SWAP_SCRIPT}`], {
    cwd: folder,
    windowsHide: true,
    detached: true,
    stdio: 'ignore',
  }).unref();
  setTimeout(() => process.exit(0), 500);
  return `оновлення до ${tag}…`;
}
