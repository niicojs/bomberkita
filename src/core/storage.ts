import { cleanName, isValidColor, isValidName, PLAYER_COLOR_COUNT } from '../../shared/protocol.ts';

export interface Profile {
  name: string;
  color: number;
}

export interface RoomSession {
  playerId: string;
  token: string;
}

const PROFILE_KEY = 'kita-boom.profile';
const MUTE_KEY = 'kita-boom.muted';
const SESSION_PREFIX = 'kita-boom.session.';

const memory = new Map<string, string>();

function readStorage(kind: 'local' | 'session', key: string): string | null {
  try {
    const storage = kind === 'local' ? window.localStorage : window.sessionStorage;
    return storage.getItem(key);
  } catch {
    return memory.get(`${kind}:${key}`) ?? null;
  }
}

function writeStorage(kind: 'local' | 'session', key: string, value: string | null): void {
  try {
    const storage = kind === 'local' ? window.localStorage : window.sessionStorage;
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    if (value === null) memory.delete(`${kind}:${key}`);
    else memory.set(`${kind}:${key}`, value);
  }
}

function randomColor(): number {
  return Math.floor(Math.random() * PLAYER_COLOR_COUNT) % PLAYER_COLOR_COUNT;
}

export function loadProfile(): Profile {
  const raw = readStorage('local', PROFILE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { name?: unknown; color?: unknown };
      const name = typeof parsed.name === 'string' ? cleanName(parsed.name) : '';
      const color = isValidColor(parsed.color) ? parsed.color : randomColor();
      return { name: isValidName(name) ? name : name.slice(0, 12), color };
    } catch {
      // On retombe sur un profil neuf.
    }
  }
  return { name: '', color: randomColor() };
}

export function saveProfile(profile: Profile): void {
  writeStorage(
    'local',
    PROFILE_KEY,
    JSON.stringify({ name: cleanName(profile.name), color: profile.color }),
  );
}

export function loadMuted(): boolean {
  return readStorage('local', MUTE_KEY) === '1';
}

export function saveMuted(muted: boolean): void {
  writeStorage('local', MUTE_KEY, muted ? '1' : '0');
}

export function loadSession(code: string): RoomSession | null {
  const raw = readStorage('session', `${SESSION_PREFIX}${code}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { playerId?: unknown; token?: unknown };
    if (typeof parsed.playerId === 'string' && typeof parsed.token === 'string') {
      return { playerId: parsed.playerId, token: parsed.token };
    }
  } catch {
    // Session illisible : on l'ignore.
  }
  return null;
}

export function saveSession(code: string, session: RoomSession): void {
  writeStorage('session', `${SESSION_PREFIX}${code}`, JSON.stringify(session));
}

export function clearSession(code: string): void {
  writeStorage('session', `${SESSION_PREFIX}${code}`, null);
}
