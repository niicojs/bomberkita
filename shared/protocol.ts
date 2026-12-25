/**
 * Contrat partagé entre le client et le Durable Object (salon de jeu).
 * Aucun import DOM / Worker ici : ce fichier est utilisable des deux côtés.
 */

export const MAX_PLAYERS = 4;
export const ROOM_CODE_LENGTH = 4;
/** Alphabet sans I, O, 0 et 1 pour éviter les confusions à la saisie. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Styles de carte tirés au sort à chaque manche. */
export const MAP_THEMES = ['station', 'minecraft', 'jungle'] as const;
export type MapTheme = (typeof MAP_THEMES)[number];

export function isMapTheme(value: unknown): value is MapTheme {
  return value === 'station' || value === 'minecraft' || value === 'jungle';
}

export function mapThemeLabel(theme: MapTheme): string {
  switch (theme) {
    case 'minecraft':
      return 'Minecraft';
    case 'jungle':
      return 'Jungle';
    default:
      return 'Station';
  }
}

export const GRID_W = 15;
export const GRID_H = 13;
export const TILE = 16;
export const CANVAS_W = GRID_W * TILE;
export const CANVAS_H = GRID_H * TILE;

export const TICK_MS = 33;
export const BROADCAST_MS = 50;
export const COUNTDOWN_MS = 3400;
export const BOMB_FUSE_MS = 2500;
export const EXPLOSION_MS = 520;
export const DISCONNECT_GRACE_MS = 15_000;
export const EMOTE_COOLDOWN_MS = 1200;
export const EMOTE_SHOW_MS = 2400;

export const NAME_MIN = 3;
export const NAME_MAX = 12;

export const BASE_BOMBS = 1;
export const MAX_BOMBS = 5;
export const BASE_RANGE = 2;
export const MAX_RANGE = 6;
export const MAX_SPEED_LEVEL = 3;
/** Durée d'un déplacement d'une case, selon le niveau de vitesse (0 à 3). */
export const MOVE_MS_BY_SPEED = [125, 110, 96, 84] as const;

/** Probabilité qu'un bloc détruit libère un bonus. */
export const POWERUP_CHANCE = 0.42;

export const POWERUP_TYPES = ['bomb', 'range', 'speed'] as const;
export type PowerupType = (typeof POWERUP_TYPES)[number];

export const DIR_UP = 0;
export const DIR_RIGHT = 1;
export const DIR_DOWN = 2;
export const DIR_LEFT = 3;
export type Dir = 0 | 1 | 2 | 3;
export type InputDir = -1 | Dir;

export const DIR_DX: readonly number[] = [0, 1, 0, -1];
export const DIR_DY: readonly number[] = [-1, 0, 1, 0];

export function oppositeDir(dir: Dir): Dir {
  return ((dir + 2) % 4) as Dir;
}

export function isDir(value: unknown): value is Dir {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

export function isInputDir(value: unknown): value is InputDir {
  return value === -1 || isDir(value);
}

export function isPowerupType(value: unknown): value is PowerupType {
  return value === 'bomb' || value === 'range' || value === 'speed';
}

/* -------------------------------------------------------------------------- */
/*                                  Couleurs                                  */
/* -------------------------------------------------------------------------- */

export interface PlayerColor {
  readonly key: string;
  readonly label: string;
  readonly hex: string;
  readonly dark: string;
  readonly light: string;
}

export const PLAYER_COLORS: readonly PlayerColor[] = [
  { key: 'fraise', label: 'Fraise', hex: '#ff5d8f', dark: '#b5215a', light: '#ffb3cd' },
  { key: 'orange', label: 'Orange', hex: '#ff8a3d', dark: '#b54a16', light: '#ffc58f' },
  { key: 'soleil', label: 'Soleil', hex: '#ffd23f', dark: '#b8861a', light: '#ffe98f' },
  { key: 'menthe', label: 'Menthe', hex: '#3ddc97', dark: '#16875a', light: '#a6f5d4' },
  { key: 'ocean', label: 'Océan', hex: '#4cc9f0', dark: '#1c7fa5', light: '#b3ebff' },
  { key: 'cassis', label: 'Cassis', hex: '#a78bfa', dark: '#5b3fc4', light: '#d9ccff' },
];

export const PLAYER_COLOR_COUNT = PLAYER_COLORS.length;

export function isValidColor(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < PLAYER_COLOR_COUNT
  );
}

export function playerColor(index: number): PlayerColor {
  return PLAYER_COLORS[index] ?? PLAYER_COLORS[0]!;
}

/* -------------------------------------------------------------------------- */
/*                                   Émotes                                   */
/* -------------------------------------------------------------------------- */

export const EMOTES = [
  { id: 'gg', label: 'GG' },
  { id: 'laugh', label: 'Rire' },
  { id: 'angry', label: 'Grrr' },
  { id: 'oops', label: 'Oups' },
] as const;

export type EmoteId = (typeof EMOTES)[number]['id'];

export function isEmoteId(value: unknown): value is EmoteId {
  return value === 'gg' || value === 'laugh' || value === 'angry' || value === 'oops';
}

export function emoteLabel(id: EmoteId): string {
  return EMOTES.find((emote) => emote.id === id)?.label ?? '';
}

/* -------------------------------------------------------------------------- */
/*                            Validation des entrées                          */
/* -------------------------------------------------------------------------- */

const NAME_PATTERN = /^[\p{L}\p{N} _'’-]+$/u;

/** Retire les caractères de contrôle et normalise les espaces. */
export function cleanName(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isValidName(name: string): boolean {
  const length = name.length;
  if (length < NAME_MIN || length > NAME_MAX) return false;
  if (name !== name.trim() || name.includes('  ')) return false;
  return NAME_PATTERN.test(name);
}

/** Valide un pseudo brut et renvoie le pseudo nettoyé, ou null s'il est invalide. */
export function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = cleanName(raw);
  return isValidName(cleaned) ? cleaned : null;
}

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidRoomCode(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.length !== ROOM_CODE_LENGTH) return false;
  for (const char of raw) {
    if (!ROOM_CODE_ALPHABET.includes(char)) return false;
  }
  return true;
}

/* -------------------------------------------------------------------------- */
/*                              Messages réseau                               */
/* -------------------------------------------------------------------------- */

export type Phase = 'lobby' | 'playing' | 'results';
export type RoundEndReason = 'last-standing' | 'draw';

export interface MemberView {
  id: string;
  name: string;
  color: number;
  connected: boolean;
  joinedAt: number;
  emote: EmoteId | null;
  emoteAt: number;
}

export interface PlayerView {
  id: string;
  /** Case de départ du déplacement en cours (ou case courante à l'arrêt). */
  fromX: number;
  fromY: number;
  /** Case d'arrivée du déplacement en cours (ou case courante à l'arrêt). */
  toX: number;
  toY: number;
  /** Horodatage serveur (ms) du début du déplacement. */
  moveStart: number;
  /** Horodatage serveur (ms) de fin du déplacement. */
  moveEnd: number;
  dir: Dir;
  alive: boolean;
  /** Nombre maximum de bombes simultanées. */
  bombs: number;
  /** Portée d'explosion (en cases, dans chaque direction). */
  range: number;
  /** Niveau de vitesse (0 à 3). */
  speed: number;
  blocksDestroyed: number;
}

export interface BombView {
  id: number;
  x: number;
  y: number;
  ownerId: string;
  placedAt: number;
  explodeAt: number;
  range: number;
}

export interface PowerupView {
  id: number;
  x: number;
  y: number;
  kind: PowerupType;
}

export type ExplosionCellKind =
  | 'center'
  | 'h'
  | 'v'
  | 'end-up'
  | 'end-right'
  | 'end-down'
  | 'end-left';

export interface ExplosionCellView {
  x: number;
  y: number;
  kind: ExplosionCellKind;
}

export interface ExplosionView {
  id: number;
  ownerId: string | null;
  startedAt: number;
  expiresAt: number;
  cells: ExplosionCellView[];
}

export interface GameView {
  startedAt: number;
  countdownEndsAt: number;
  /** Style visuel et motif de génération de la carte. */
  theme: MapTheme;
  /** Grille aplatie (y * GRID_W + x) : '1' = bloc destructible, '0' = sol. */
  blocks: string;
  players: PlayerView[];
  bombs: BombView[];
  powerups: PowerupView[];
  explosions: ExplosionView[];
}

export interface ResultView {
  winnerId: string | null;
  endedAt: number;
  reason: RoundEndReason;
}

export interface RoomView {
  code: string;
  phase: Phase;
  hostId: string | null;
  maxPlayers: number;
  members: MemberView[];
  game: GameView | null;
  result: ResultView | null;
}

export interface RoomSummary {
  code: string;
  phase: Phase;
  playerCount: number;
  maxPlayers: number;
  takenColors: number[];
  hostName: string | null;
}

export type GameEvent =
  | { k: 'bomb'; pid: string }
  | { k: 'boom'; pid: string | null }
  | { k: 'powerup'; pid: string; kind: PowerupType }
  | { k: 'death'; pid: string }
  | { k: 'emote'; pid: string; id: EmoteId }
  | { k: 'start' }
  | { k: 'results'; winnerId: string | null; reason: RoundEndReason };

export type ClientMessage =
  | { t: 'input'; dir: InputDir }
  | { t: 'bomb' }
  | { t: 'emote'; id: EmoteId }
  | { t: 'setColor'; color: number }
  | { t: 'start' }
  | { t: 'replay' }
  | { t: 'toLobby' }
  | { t: 'leave' }
  | { t: 'ping'; at: number };

export type ServerErrorCode =
  | 'BAD_REQUEST'
  | 'ROOM_NOT_FOUND'
  | 'IN_PROGRESS'
  | 'ROOM_FULL'
  | 'BAD_NAME'
  | 'BAD_COLOR'
  | 'COLOR_TAKEN'
  | 'NEED_PLAYERS'
  | 'NOT_HOST'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR';

export interface WelcomeMessage {
  t: 'welcome';
  you: { playerId: string; token: string };
  room: RoomView;
  serverNow: number;
}

export interface StateMessage {
  t: 'state';
  room: RoomView;
  events: GameEvent[];
  serverNow: number;
}

/* -------------------------------------------------------------------------- */
/*                        Format compact de synchronisation                    */
/* -------------------------------------------------------------------------- */

/** Joueur compact : [fromX, fromY, toX, toY, moveStart, moveEnd, dir, alive(0/1), bombs, range, speed, blocksDestroyed]. */
export type PlayerWire = [
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  moveStart: number,
  moveEnd: number,
  dir: Dir,
  alive: 0 | 1,
  bombs: number,
  range: number,
  speed: number,
  blocksDestroyed: number,
];

/** Joueur complet d'une nouvelle manche : [id, ...PlayerWire]. */
export type FullPlayerWire = [id: string, ...values: PlayerWire];

/** Bombe compacte : [id, x, y, ownerIndex (-1 si inconnu), placedAt, explodeAt, range]. */
export type BombWire = [
  id: number,
  x: number,
  y: number,
  owner: number,
  placedAt: number,
  explodeAt: number,
  range: number,
];

/** Bonus compact : [id, x, y, kind]. */
export type PowerupWire = [id: number, x: number, y: number, kind: PowerupType];

/** Case d'explosion compacte : [x, y, kindCode]. */
export type ExplosionCellWire = [x: number, y: number, kind: number];

/** Explosion compacte : [id, ownerIndex (-1 si aucun), startedAt, expiresAt, cells]. */
export type ExplosionWire = [
  id: number,
  owner: number,
  startedAt: number,
  expiresAt: number,
  cells: ExplosionCellWire[],
];

/** État complet d'une manche (envoyé une seule fois au début). */
export interface FullGameWire {
  s: number;
  c: number;
  /** Style de la carte. */
  th: MapTheme;
  b: string;
  p: FullPlayerWire[];
  bo: BombWire[];
  pu: PowerupWire[];
  ex: ExplosionWire[];
}

/** Modifications incrémentales d'une manche en cours. */
export interface GameDeltaWire {
  /** Joueurs modifiés : [index, PlayerWire]. */
  p?: Array<[index: number, player: PlayerWire]>;
  /** Indices des blocs détruits. */
  b?: number[];
  /** Liste complète des bombes si elle a changé. */
  bo?: BombWire[];
  /** Liste complète des bonus si elle a changé. */
  pu?: PowerupWire[];
  /** Nouvelles explosions. */
  exa?: ExplosionWire[];
  /** Identifiants des explosions terminées. */
  exr?: number[];
}

/** Patch d'un salon : seuls les champs présents ont changé. */
export interface RoomPatch {
  ph?: Phase;
  h?: string | null;
  m?: MemberView[];
  r?: ResultView | null;
  /** Nouvelle manche complète, ou null quand la manche est démontée. */
  g?: FullGameWire | null;
  /** Delta de la manche en cours. */
  d?: GameDeltaWire;
}

/** Message de synchronisation incrémentale : rien n'est envoyé si rien ne change. */
export interface PatchMessage {
  t: 'patch';
  /** Horodatage serveur (ms). */
  n: number;
  e?: GameEvent[];
  p?: RoomPatch;
}

export interface PongMessage {
  t: 'pong';
  at: number;
  now: number;
}

export interface ErrorMessage {
  t: 'error';
  code: ServerErrorCode;
  message: string;
}

export type ServerMessage =
  | WelcomeMessage
  | StateMessage
  | PatchMessage
  | PongMessage
  | ErrorMessage;

export interface CreateRoomResponse {
  code: string;
}

export interface ApiErrorResponse {
  error: string;
  message: string;
}
