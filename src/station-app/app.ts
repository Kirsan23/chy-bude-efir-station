// «Чи буде ефір? — станція»: the streamer's program. Once a minute it reads the station's charge and sends it to
// the extension's Worker, which shows it in the channel's panel. Its settings page is served on 127.0.0.1 only.
// Built into a single exe by scripts/station-app.ts; `--background` starts it without opening the page.
import { execFile, spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { READING_EVERY_MS, STATION_API, type StationReading } from '../station.ts';
import { PAGE } from './page.ts';
import { protect, unprotect } from './secrets.ts';
import {
  ecoflowReading,
  type EcoFlowSettings,
  type SourceId,
  SourceError,
  simulatorReading,
  windowsBatteryReading,
} from './sources.ts';
import { checkForUpdate, VERSION } from './update.ts';

const WORKER = STATION_API;
/** Fixed, so a second start finds the first one and only opens its page. */
const PORT = 47_823;
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const RUN_VALUE = 'ChyBudeEfirStation';

interface Settings {
  source: SourceId;
  ecoflow: Omit<EcoFlowSettings, 'secretKey'> & { secretKeySealed: string };
  tokenSealed: string;
  channelId: string;
}

const folder = join(process.env['APPDATA'] ?? process.cwd(), 'ChyBudeEfirStation');
const settingsFile = join(folder, 'settings.json');

const defaults = (): Settings => ({
  // Not the simulator: made-up charge must reach viewers only when the streamer chose it.
  source: 'battery',
  ecoflow: { host: 'api-e.ecoflow.com', accessKey: '', serial: '', secretKeySealed: '' },
  tokenSealed: '',
  channelId: '',
});

async function load(): Promise<Settings> {
  try {
    const saved = JSON.parse(await readFile(settingsFile, 'utf8')) as Partial<Settings>;
    return { ...defaults(), ...saved, ecoflow: { ...defaults().ecoflow, ...saved.ecoflow } };
  } catch {
    return defaults();
  }
}

async function save(settings: Settings): Promise<void> {
  await mkdir(folder, { recursive: true });
  await writeFile(settingsFile, JSON.stringify(settings, null, 2));
}

const startedAt = Date.now();
let settings = defaults();
let token = '';
let reading: StationReading | null = null;
let error = '';
let sentAt = 0;
let update = '';
let autostart = false;

async function readSource(): Promise<StationReading> {
  if (settings.source === 'battery') return windowsBatteryReading();
  if (settings.source === 'ecoflow')
    return ecoflowReading({ ...settings.ecoflow, secretKey: await unprotect(settings.ecoflow.secretKeySealed) });
  return simulatorReading(startedAt, Date.now());
}

async function tick(): Promise<void> {
  try {
    reading = await readSource();
    error = '';
  } catch (failure) {
    reading = null;
    error = failure instanceof SourceError ? failure.message : 'Не вдалося прочитати заряд.';
    return;
  }
  if (!token) return;
  try {
    const response = await fetch(`${WORKER}/station/reading`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(reading),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) sentAt = Date.now();
    else if (response.status === 401) {
      // Unlinked from the config page: forget the token so the page asks for a new code.
      token = '';
      settings = { ...settings, tokenSealed: '', channelId: '' };
      await save(settings);
      error = 'Канал відключив станцію. Отримайте новий код у налаштуваннях розширення.';
    } else if (response.status !== 429) error = `Сервер відповів ${response.status}. Спробуємо ще раз за хвилину.`;
  } catch {
    error = 'Немає інтернету або сервер недоступний. Спробуємо ще раз за хвилину.';
  }
}

const reg = (args: string[]): Promise<boolean> =>
  new Promise((resolve) => execFile('reg.exe', args, { windowsHide: true }, (failure) => resolve(!failure)));

const readAutostart = () => reg(['query', RUN_KEY, '/v', RUN_VALUE]);
const setAutostart = (on: boolean) =>
  on
    ? reg(['add', RUN_KEY, '/v', RUN_VALUE, '/t', 'REG_SZ', '/d', `"${process.execPath}" --background`, '/f'])
    : reg(['delete', RUN_KEY, '/v', RUN_VALUE, '/f']);

const state = () => ({
  version: VERSION,
  update,
  source: settings.source,
  ecoflow: { host: settings.ecoflow.host, accessKey: settings.ecoflow.accessKey, serial: settings.ecoflow.serial },
  linked: !!token,
  channelId: settings.channelId,
  reading,
  error,
  sentAt,
  autostart,
});

async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const chunk of request) {
    text += chunk;
    if (text.length > 10_000) break;
  }
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const text = (value: unknown, max = 200): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const send = (status: number, value: unknown) => {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(value));
  };
  // Only this machine's browser, on this exact address: blocks DNS rebinding from other sites.
  if (request.headers.host !== `127.0.0.1:${PORT}`) return send(403, { error: 'host' });
  if (request.method === 'GET' && request.url === '/') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return void response.end(PAGE);
  }
  if (request.method === 'GET' && request.url === '/api/state') return send(200, state());
  // A custom header makes other sites' scripts need a CORS preflight, which this server never grants.
  if (request.method !== 'POST' || request.headers['x-station'] !== '1') return send(404, { error: 'not_found' });
  const input = await body(request);
  switch (request.url) {
    case '/api/settings': {
      const source = input['source'];
      const ecoflow = (input['ecoflow'] ?? {}) as Record<string, unknown>;
      const secret = text(ecoflow['secretKey']);
      settings = {
        ...settings,
        source: source === 'simulator' || source === 'ecoflow' ? source : 'battery',
        ecoflow: {
          host: text(ecoflow['host']) === 'api.ecoflow.com' ? 'api.ecoflow.com' : 'api-e.ecoflow.com',
          accessKey: text(ecoflow['accessKey']),
          serial: text(ecoflow['serial']),
          secretKeySealed: secret ? await protect(secret) : settings.ecoflow.secretKeySealed,
        },
      };
      await save(settings);
      await tick();
      return send(200, state());
    }
    case '/api/link': {
      try {
        const answer = await fetch(`${WORKER}/station/link`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: text(input['code'], 20) }),
          signal: AbortSignal.timeout(15_000),
        });
        const result = (await answer.json().catch(() => ({}))) as { token?: string; channelId?: string };
        if (!answer.ok || !result.token) {
          error = 'Код не підійшов. Він діє 10 хвилин і лише один раз — отримайте новий.';
          return send(200, { ...state(), error });
        }
        token = result.token;
        settings = { ...settings, tokenSealed: await protect(token), channelId: result.channelId ?? '' };
        await save(settings);
        error = '';
        await tick();
      } catch {
        error = 'Немає зв’язку з сервером.';
      }
      return send(200, state());
    }
    case '/api/unlink': {
      if (token)
        await fetch(`${WORKER}/station/link`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(15_000),
        }).catch(() => undefined);
      token = '';
      settings = { ...settings, tokenSealed: '', channelId: '' };
      await save(settings);
      return send(200, state());
    }
    case '/api/autostart': {
      await setAutostart(input['on'] === true);
      autostart = await readAutostart();
      return send(200, state());
    }
    case '/api/quit': {
      send(200, { ok: true });
      setTimeout(() => process.exit(0), 200);
      return;
    }
  }
  send(404, { error: 'not_found' });
}

const openPage = () =>
  spawn('cmd.exe', ['/c', 'start', '', `http://127.0.0.1:${PORT}/`], { windowsHide: true, detached: true }).unref();

const server = createServer((request, response) => {
  handle(request, response).catch(() => {
    if (!response.headersSent) response.writeHead(500);
    response.end();
  });
});
server.on('error', (failure: NodeJS.ErrnoException) => {
  // Already running (autostart, or a second double-click): show that one's page and leave.
  if (failure.code === 'EADDRINUSE') openPage();
  process.exit(failure.code === 'EADDRINUSE' ? 0 : 1);
});
const lookForUpdate = async () => {
  update = await checkForUpdate().catch(() => '');
};

// Bundled as CommonJS for the single-file exe, so no top-level await.
async function main(): Promise<void> {
  settings = await load();
  token = await unprotect(settings.tokenSealed).catch(() => '');
  server.listen(PORT, '127.0.0.1', () => {
    // --no-page is for checks: the page is then opened by hand.
    if (process.argv.includes('--no-page')) return;
    if (!process.argv.includes('--background') || !token) openPage();
  });
  autostart = await readAutostart();
  await tick();
  setInterval(() => void tick(), READING_EVERY_MS);
  // Not right after an update: a failed swap or a wrongly numbered release would download the exe in a loop.
  if (!process.argv.includes('--updated')) void lookForUpdate();
  setInterval(() => void lookForUpdate(), 6 * 60 * 60_000);
}

void main();
