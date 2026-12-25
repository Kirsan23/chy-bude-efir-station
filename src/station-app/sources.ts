// Where the station program reads the charge from. Each source returns a reading or throws a message the
// streamer can act on (in Ukrainian: the program's page shows it as is).
import { execFile } from 'node:child_process';
import { createHmac, randomInt } from 'node:crypto';
import type { StationReading } from '../station.ts';

export type SourceId = 'simulator' | 'battery' | 'ecoflow';

export interface EcoFlowSettings {
  /** api.ecoflow.com, or api-e.ecoflow.com for accounts in Europe. */
  host: string;
  accessKey: string;
  secretKey: string;
  serial: string;
}

export class SourceError extends Error {}

// --- Simulator: lets the whole chain be tried without a station.

/** A battery that drains 1% a minute down to 20%, then charges 2% a minute back to 100%. */
export function simulatorReading(startedAt: number, now: number): StationReading {
  const minute = Math.floor((now - startedAt) / 60_000);
  const cycle = 80 + 40; // 80 minutes down, 40 up
  const at = minute % cycle;
  const discharging = at < 80;
  const percent = discharging ? 100 - at : 20 + (at - 80) * 2;
  return { percent, minutes: discharging ? Math.round(percent * 1.5) : null, onBattery: discharging };
}

// --- A UPS on USB or a laptop battery: Windows reports both as a battery.

/** Win32_Battery's "unknown" run time. */
const UNKNOWN_RUNTIME = 71_582_788;

export function readWindowsBatteryJson(text: string): StationReading {
  let value: unknown;
  try {
    value = JSON.parse(text || 'null');
  } catch {
    throw new SourceError('Windows не відповів про батарею.');
  }
  const battery = (Array.isArray(value) ? value[0] : value) as Record<string, unknown> | null;
  if (!battery || typeof battery['EstimatedChargeRemaining'] !== 'number')
    throw new SourceError('Windows не бачить ні ДБЖ, ні батареї. Підключіть ДБЖ кабелем USB.');
  const runtime = battery['EstimatedRunTime'];
  // BatteryStatus 1 is "discharging"; 2 and the charging codes mean mains power.
  const status = battery['BatteryStatus'];
  return {
    percent: battery['EstimatedChargeRemaining'],
    minutes: typeof runtime === 'number' && runtime > 0 && runtime !== UNKNOWN_RUNTIME ? runtime : null,
    onBattery: typeof status === 'number' ? status === 1 : null,
  };
}

export function windowsBatteryReading(): Promise<StationReading> {
  const script =
    'Get-CimInstance Win32_Battery | Select-Object EstimatedChargeRemaining,EstimatedRunTime,BatteryStatus | ConvertTo-Json -Compress';
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 20_000 },
      (error, stdout) => {
        if (error) return reject(new SourceError('Не вдалося спитати Windows про батарею.'));
        try {
          resolve(readWindowsBatteryJson(stdout.trim()));
        } catch (failure) {
          reject(failure);
        }
      },
    );
  });
}

// --- EcoFlow: the official developer API (developer.ecoflow.com). The streamer gets their own keys there.

/** EcoFlow's signature: HMAC-SHA256 over the sorted query plus accessKey, nonce and timestamp, in hex. */
export function ecoflowSignature(
  query: Record<string, string>,
  accessKey: string,
  secretKey: string,
  nonce: string,
  timestamp: string,
): string {
  const params = Object.keys(query)
    .sort()
    .map((key) => `${key}=${query[key]}`);
  params.push(`accessKey=${accessKey}`, `nonce=${nonce}`, `timestamp=${timestamp}`);
  return createHmac('sha256', secretKey).update(params.join('&')).digest('hex');
}

// Field names differ between models; the first one present wins. Checked against public integrations, not a
// real device: the first streamer with an EcoFlow confirms them.
const SOC_KEYS = ['pd.soc', 'bms_emsStatus.lcdShowSoc', 'bms_bmsStatus.soc', 'cmsBattSoc', 'bmsBattSoc', 'soc'];
const RUNTIME_KEYS = ['bms_emsStatus.dsgRemainTime', 'cmsDsgRemTime', 'pd.remainTime'];
const INPUT_KEYS = ['pd.wattsInSum', 'inv.inputWatts', 'powInSumW'];

const pick = (data: Record<string, unknown>, keys: string[]): number | null => {
  for (const key of keys) {
    const value = data[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return null;
};

export function readEcoFlowQuota(body: unknown): StationReading {
  const { code, message, data } = (body ?? {}) as { code?: unknown; message?: unknown; data?: unknown };
  if (String(code) !== '0')
    throw new SourceError(
      `EcoFlow відмовив: ${typeof message === 'string' ? message.slice(0, 120) : `код ${String(code)}`}. Перевірте ключі та серійний номер.`,
    );
  const fields = (data ?? {}) as Record<string, unknown>;
  const percent = pick(fields, SOC_KEYS);
  if (percent === null) throw new SourceError('EcoFlow не назвав заряд для цієї моделі. Напишіть нам модель станції.');
  const runtime = pick(fields, RUNTIME_KEYS);
  const input = pick(fields, INPUT_KEYS);
  return {
    percent,
    // pd.remainTime is negative while discharging on some models; only the discharge time is wanted.
    minutes: runtime === null ? null : Math.abs(runtime),
    onBattery: input === null ? null : input <= 0,
  };
}

export async function ecoflowReading(settings: EcoFlowSettings, send: typeof fetch = fetch): Promise<StationReading> {
  const host = settings.host === 'api-e.ecoflow.com' ? 'api-e.ecoflow.com' : 'api.ecoflow.com';
  if (!settings.accessKey || !settings.secretKey || !settings.serial)
    throw new SourceError('Вкажіть Access Key, Secret Key і серійний номер станції.');
  const query = { sn: settings.serial };
  const nonce = String(randomInt(100_000, 1_000_000));
  const timestamp = String(Date.now());
  let response: Response;
  try {
    response = await send(`https://${host}/iot-open/sign/device/quota/all?${new URLSearchParams(query)}`, {
      headers: {
        accessKey: settings.accessKey,
        nonce,
        timestamp,
        sign: ecoflowSignature(query, settings.accessKey, settings.secretKey, nonce, timestamp),
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new SourceError('Немає зв’язку з EcoFlow.');
  }
  if (!response.ok) throw new SourceError(`EcoFlow відповів ${response.status}.`);
  return readEcoFlowQuota(await response.json().catch(() => null));
}
