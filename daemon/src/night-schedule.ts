// Night override for the OpenClaw avatar fork: the screen sleeps 20:00–07:00 by default.
// Agent Buddy's own 2-minute idle sleep is unchanged; this window suppresses the display even
// while an agent is working.

export interface NightWindow {
  startMinutes: number;
  endMinutes: number;
}

export const defaultNightStart = '20:00';
export const defaultNightEnd = '07:00';

export function parseClockMinutes(text: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

// A missing or invalid value falls back to the default. Equal start and end disables the override.
export function nightWindowFromEnv(env: Record<string, string | undefined> = process.env): NightWindow | null {
  const start = parseClockMinutes(env.AGENT_COMPANION_NIGHT_START ?? defaultNightStart)
    ?? parseClockMinutes(defaultNightStart)!;
  const end = parseClockMinutes(env.AGENT_COMPANION_NIGHT_END ?? defaultNightEnd)
    ?? parseClockMinutes(defaultNightEnd)!;
  if (start === end) return null;
  return {startMinutes: start, endMinutes: end};
}

export function isNightAt(date: Date, window: NightWindow): boolean {
  const minutes = date.getHours() * 60 + date.getMinutes();
  return window.startMinutes > window.endMinutes
    ? minutes >= window.startMinutes || minutes < window.endMinutes
    : minutes >= window.startMinutes && minutes < window.endMinutes;
}
