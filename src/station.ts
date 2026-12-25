// A streamer's power station (or UPS) as the panel shows it: the charge the station program sends to the Worker,
// which passes it on to the panel. Shared by the Worker, the panel and the station program.

/** One reading of the station, as the program sends it. */
export interface StationReading {
  /** Charge, 0–100. */
  percent: number;
  /** Minutes the station says it will last at the current load; null when it does not say or is charging. */
  minutes: number | null;
  /** True when the station is feeding the PC from its battery, false on mains, null when it cannot tell. */
  onBattery: boolean | null;
}

/** A reading as the panel receives it: in a PubSub broadcast and in the developer segment. */
export interface StationState extends StationReading {
  v: 1;
  /** When the Worker received it, ms. */
  at: number;
}

/** The Worker's address: the program and the config page call its /station/ API. */
export const STATION_API = 'https://chy-bude-efir.strimafon.workers.dev';
/** Where streamers download the program; the config page's URL allowlist in the Twitch console must hold it. */
export const STATION_DOWNLOAD = 'https://github.com/Kirsan23/chy-bude-efir-station/releases/latest';

/** The program sends at most this often; the Worker refuses anything sooner. */
export const READING_EVERY_MS = 60_000;
/** A reading older than this means the program or the PC is off: the panel stops showing it. */
export const STATION_STALE_MS = 10 * 60_000;
/** The topic of the PubSub broadcast that carries a reading. */
export const STATION_MESSAGE = 'station';

const MAX_MINUTES = 7 * 24 * 60;

/** A reading from untrusted input, or null when it does not make sense. */
export function parseReading(value: unknown): StationReading | null {
  if (!value || typeof value !== 'object') return null;
  const { percent, minutes, onBattery } = value as Record<string, unknown>;
  if (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0 || percent > 100) return null;
  const runtime =
    typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0 && minutes <= MAX_MINUTES
      ? Math.round(minutes)
      : null;
  return {
    percent: Math.round(percent),
    minutes: runtime,
    onBattery: typeof onBattery === 'boolean' ? onBattery : null,
  };
}

/** The station's state from the developer segment or a broadcast, or null. */
export function parseStation(content: string | undefined): StationState | null {
  if (!content) return null;
  try {
    const value = JSON.parse(content) as Record<string, unknown>;
    const reading = parseReading(value);
    if (!reading || value['v'] !== 1 || typeof value['at'] !== 'number') return null;
    return { v: 1, at: value['at'], ...reading };
  } catch {
    return null;
  }
}

/** Whether a state is fresh enough to show. */
export const stationFresh = (state: StationState | null, now: number): state is StationState =>
  !!state && now - state.at < STATION_STALE_MS && state.at - now < 60_000;

/**
 * Whether the station carries a stream through its dark part. Only the first outage still ahead counts (the one going
 * on now, or the next one): later outages depend on how much it recharges in between. Needs the station's run time.
 * Minutes are of the Kyiv day.
 */
export function stationCovers(
  off: Array<[number, number]>,
  stream: [number, number],
  now: number,
  state: StationReading,
): boolean {
  const runtime = state.minutes;
  if (runtime === null) return false;
  const start = Math.max(stream[0], now);
  const end = stream[1];
  const ahead = off.filter(([, to]) => to > now);
  const overlapping = ahead.filter(([from, to]) => Math.min(to, end) > Math.max(from, start));
  const [first] = ahead;
  if (!first || overlapping.length !== 1 || overlapping[0] !== first) return false;
  const [from, to] = first;
  const darkFrom = Math.max(from, start);
  const darkTo = Math.min(to, end);
  // On battery now: it drains from now. A coming outage: from the start of the stream's dark part.
  return darkTo - (from <= now ? now : darkFrom) <= runtime;
}

/** «2 год 5 хв»-style parts of a run time; from five hours on, whole hours: the station's guess is no finer. */
export const runtimeParts = (minutes: number): { hours: number; minutes: number } => ({
  hours: Math.floor(minutes / 60),
  minutes: minutes >= 300 ? 0 : minutes % 60,
});
