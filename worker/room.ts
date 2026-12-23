import { DurableObject } from 'cloudflare:workers';
import {
  BROADCAST_MS,
  DISCONNECT_GRACE_MS,
  EMOTE_COOLDOWN_MS,
  EMOTE_SHOW_MS,
  MAX_PLAYERS,
  TICK_MS,
  isEmoteId,
  isInputDir,
  isValidColor,
  isValidRoomCode,
  sanitizeName,
  type ClientMessage,
  type EmoteId,
  type ErrorMessage,
  type GameEvent,
  type MemberView,
  type PatchMessage,
  type Phase,
  type ResultView,
  type RoomPatch,
  type RoomSummary,
  type RoomView,
  type ServerErrorCode,
  type ServerMessage,
  type StateMessage,
  type WelcomeMessage,
} from '../shared/protocol.ts';
import { diffRoom } from '../shared/sync.ts';
import { GameEngine } from './engine.ts';
import { apiError, jsonResponse } from './http.ts';

interface Member {
  id: string;
  token: string;
  name: string;
  color: number;
  joinedAt: number;
  connected: boolean;
  ws: WebSocket | null;
  emote: EmoteId | null;
  emoteAt: number;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
  lastEmoteAt: number;
  msgWindowAt: number;
  msgCount: number;
  /** Dernière vue reçue par ce client (base de calcul du prochain patch). */
  lastView: RoomView | null;
}

const MAX_MESSAGE_LENGTH = 1024;
const MAX_MESSAGES_PER_SECOND = 80;

function randomHex(bytes: number): string {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  let out = '';
  for (const value of values) out += value.toString(16).padStart(2, '0');
  return out;
}

/**
 * Un Durable Object par salon. Il est l'unique autorité sur l'état de la partie :
 * les clients envoient leurs intentions, le salon simule et diffuse des instantanés.
 *
 * API interne (appelée par le Worker) :
 *   POST /create                 -> initialise le salon (201) ou signale un conflit (409)
 *   GET  /api/rooms/:code        -> résumé public du salon
 *   GET  /api/rooms/:code/ws     -> passage en WebSocket
 */
export class GameRoom extends DurableObject {
  private initialized = false;
  private code = '';
  private phase: Phase = 'lobby';
  private hostId: string | null = null;
  private members: Member[] = [];
  private game: GameEngine | null = null;
  private result: ResultView | null = null;
  private pendingEvents: GameEvent[] = [];
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private lastBroadcastAt = 0;

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/create') {
      if (request.method !== 'POST') return apiError('BAD_REQUEST', 'Méthode non autorisée.', 405);
      return this.handleCreate(request);
    }
    if (path === '/summary') {
      if (request.method !== 'GET') return apiError('BAD_REQUEST', 'Méthode non autorisée.', 405);
      return this.handleSummary();
    }
    if (path.startsWith('/api/rooms/') && path.endsWith('/ws')) {
      if (request.method !== 'GET') return apiError('BAD_REQUEST', 'Méthode non autorisée.', 405);
      return this.handleWebSocket(request);
    }
    return apiError('NOT_FOUND', 'Route inconnue.', 404);
  }

  /* ------------------------------------------------------------------ */
  /*                            HTTP interne                             */
  /* ------------------------------------------------------------------ */

  private async handleCreate(request: Request): Promise<Response> {
    if (this.initialized) {
      return apiError('ROOM_EXISTS', 'Ce code de salon est déjà utilisé.', 409);
    }

    let body: unknown = null;
    try {
      body = await request.json();
    } catch {
      body = null;
    }
    const rawCode =
      body !== null && typeof body === 'object' && 'code' in body
        ? (body as { code: unknown }).code
        : null;
    const code = typeof rawCode === 'string' ? rawCode.toUpperCase() : '';
    if (!isValidRoomCode(code)) return apiError('BAD_REQUEST', 'Code de salon invalide.', 400);

    this.initialized = true;
    this.code = code;
    this.phase = 'lobby';
    this.hostId = null;
    this.members = [];
    this.game = null;
    this.result = null;
    this.pendingEvents = [];
    return jsonResponse({ code }, 201);
  }

  private handleSummary(): Response {
    if (!this.initialized) {
      return apiError('ROOM_NOT_FOUND', "Ce salon n'existe pas ou a expiré.", 404);
    }
    const host = this.members.find((member) => member.id === this.hostId) ?? null;
    const summary: RoomSummary = {
      code: this.code,
      phase: this.phase,
      playerCount: this.members.length,
      maxPlayers: MAX_PLAYERS,
      takenColors: this.members.map((member) => member.color),
      hostName: host?.name ?? null,
    };
    return jsonResponse(summary);
  }

  /* ------------------------------------------------------------------ */
  /*                             WebSocket                               */
  /* ------------------------------------------------------------------ */

  private handleWebSocket(request: Request): Response {
    const upgrade = request.headers.get('Upgrade');
    if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
      return apiError('BAD_REQUEST', 'Connexion WebSocket attendue.', 426);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    const url = new URL(request.url);
    const now = Date.now();

    // 1) Tentative de reconnexion avec la session existante.
    const playerId = url.searchParams.get('playerId');
    const token = url.searchParams.get('token');
    if (playerId && token) {
      const existing = this.members.find(
        (member) => member.id === playerId && member.token === token,
      );
      if (existing) {
        this.reconnectMember(existing, server, now);
        return new Response(null, { status: 101, webSocket: client });
      }
      // Session inconnue (salon recréé, joueur retiré…) : on retombe sur un join classique.
    }

    // 2) Nouveau joueur.
    if (!this.initialized) {
      this.rejectSocket(server, 'ROOM_NOT_FOUND', "Ce salon n'existe pas ou a expiré.");
      return new Response(null, { status: 101, webSocket: client });
    }
    if (this.phase !== 'lobby') {
      this.rejectSocket(
        server,
        'IN_PROGRESS',
        this.phase === 'playing'
          ? 'Une manche est déjà en cours dans ce salon. Attends le prochain lien !'
          : "La manche vient de se terminer. Demande à l'hôte de revenir au salon.",
      );
      return new Response(null, { status: 101, webSocket: client });
    }

    const name = sanitizeName(url.searchParams.get('name'));
    if (!name) {
      this.rejectSocket(
        server,
        'BAD_NAME',
        'Choisis un pseudo de 3 à 12 caractères (lettres, chiffres, espaces, - ou _).',
      );
      return new Response(null, { status: 101, webSocket: client });
    }

    const colorRaw = url.searchParams.get('color');
    const color = colorRaw !== null && colorRaw !== '' ? Number(colorRaw) : Number.NaN;
    if (!isValidColor(color)) {
      this.rejectSocket(server, 'BAD_COLOR', 'Choisis une couleur valide.');
      return new Response(null, { status: 101, webSocket: client });
    }
    if (this.members.length >= MAX_PLAYERS) {
      this.rejectSocket(server, 'ROOM_FULL', 'Ce salon est complet (4 Kitas maximum).');
      return new Response(null, { status: 101, webSocket: client });
    }
    if (this.members.some((member) => member.color === color)) {
      this.rejectSocket(
        server,
        'COLOR_TAKEN',
        'Cette couleur vient d’être prise. Choisis-en une autre !',
      );
      return new Response(null, { status: 101, webSocket: client });
    }

    const member: Member = {
      id: randomHex(6),
      token: randomHex(24),
      name,
      color,
      joinedAt: now,
      connected: true,
      ws: server,
      emote: null,
      emoteAt: 0,
      disconnectTimer: null,
      lastEmoteAt: 0,
      msgWindowAt: now,
      msgCount: 0,
      lastView: null,
    };
    this.members.push(member);
    this.ensureHost();
    this.attachSocket(server, member);
    this.sendWelcome(server, member, now);
    this.broadcast(now);

    return new Response(null, { status: 101, webSocket: client });
  }

  private rejectSocket(ws: WebSocket, code: ServerErrorCode, message: string): void {
    const payload: ErrorMessage = { t: 'error', code, message };
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Le socket est peut-être déjà fermé.
    }
    try {
      ws.close(4003, 'JOIN_REFUSED');
    } catch {
      // Rien à faire.
    }
  }

  private reconnectMember(member: Member, ws: WebSocket, now: number): void {
    const previous = member.ws;
    if (member.disconnectTimer !== null) {
      clearTimeout(member.disconnectTimer);
      member.disconnectTimer = null;
    }
    member.ws = ws;
    member.connected = true;
    this.ensureHost();
    this.attachSocket(ws, member);
    if (previous && previous !== ws) {
      try {
        previous.close(4001, 'Session reprise');
      } catch {
        // L'ancien socket est déjà fermé.
      }
    }
    this.sendWelcome(ws, member, now);
    this.broadcast(now);
  }

  private attachSocket(ws: WebSocket, member: Member): void {
    ws.addEventListener('message', (event: MessageEvent) => {
      if (member.ws !== ws) return;
      const raw = event.data;
      if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_LENGTH) return;
      const now = Date.now();
      if (now - member.msgWindowAt > 1000) {
        member.msgWindowAt = now;
        member.msgCount = 0;
      }
      member.msgCount += 1;
      if (member.msgCount > MAX_MESSAGES_PER_SECOND) return;

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return;
      }
      if (parsed === null || typeof parsed !== 'object') return;
      this.onMessage(member, parsed as ClientMessage);
    });

    const onGone = () => this.onSocketClosed(member, ws);
    ws.addEventListener('close', onGone);
    ws.addEventListener('error', onGone);
  }

  private onSocketClosed(member: Member, ws: WebSocket): void {
    if (member.ws !== ws) return;
    member.ws = null;
    member.connected = false;
    const now = Date.now();
    if (this.phase === 'playing' && this.game) this.game.setInput(member.id, -1);
    if (member.disconnectTimer !== null) clearTimeout(member.disconnectTimer);
    member.disconnectTimer = setTimeout(() => this.onGraceExpired(member.id), DISCONNECT_GRACE_MS);
    this.ensureHost();
    this.broadcast(now);
  }

  private onGraceExpired(playerId: string): void {
    const member = this.members.find((candidate) => candidate.id === playerId);
    if (!member || member.connected) return;
    member.disconnectTimer = null;
    this.removeMember(member, Date.now());
  }

  /* ------------------------------------------------------------------ */
  /*                         Messages des clients                        */
  /* ------------------------------------------------------------------ */

  private onMessage(member: Member, message: ClientMessage): void {
    const now = Date.now();
    switch (message.t) {
      case 'ping': {
        if (typeof message.at !== 'number' || !Number.isFinite(message.at)) return;
        this.sendMessage(member, { t: 'pong', at: message.at, now });
        return;
      }
      case 'input': {
        if (this.phase !== 'playing' || !this.game || !isInputDir(message.dir)) return;
        this.game.setInput(member.id, message.dir);
        return;
      }
      case 'bomb': {
        if (this.phase !== 'playing' || !this.game) return;
        this.game.requestBomb(member.id, now);
        return;
      }
      case 'emote': {
        if (!isEmoteId(message.id)) return;
        if (now - member.lastEmoteAt < EMOTE_COOLDOWN_MS) return;
        member.lastEmoteAt = now;
        member.emote = message.id;
        member.emoteAt = now;
        this.pendingEvents.push({ k: 'emote', pid: member.id, id: message.id });
        this.broadcast(now);
        return;
      }
      case 'setColor': {
        if (this.phase === 'playing') return;
        if (!isValidColor(message.color)) {
          this.sendError(member, 'BAD_COLOR', 'Couleur invalide.');
          return;
        }
        if (this.members.some((other) => other.id !== member.id && other.color === message.color)) {
          this.sendError(member, 'COLOR_TAKEN', 'Cette couleur est déjà prise.');
          return;
        }
        if (member.color !== message.color) {
          member.color = message.color;
          this.broadcast(now);
        }
        return;
      }
      case 'start': {
        if (this.phase !== 'lobby') return;
        if (this.hostId !== member.id) {
          this.sendError(member, 'NOT_HOST', "Seul l'hôte peut lancer la manche.");
          return;
        }
        if (!this.startRound(now)) {
          this.sendError(
            member,
            'NEED_PLAYERS',
            'Il faut au moins 2 joueurs connectés pour lancer la manche.',
          );
        }
        return;
      }
      case 'replay': {
        if (this.phase !== 'results') return;
        if (this.hostId !== member.id) {
          this.sendError(member, 'NOT_HOST', "Seul l'hôte peut relancer une manche.");
          return;
        }
        if (!this.startRound(now)) {
          this.sendError(
            member,
            'NEED_PLAYERS',
            'Il faut au moins 2 joueurs connectés pour rejouer.',
          );
        }
        return;
      }
      case 'toLobby': {
        if (this.phase !== 'results') return;
        if (this.hostId !== member.id) {
          this.sendError(member, 'NOT_HOST', "Seul l'hôte peut revenir au salon.");
          return;
        }
        this.stopTicker();
        this.pruneDisconnected();
        this.ensureHost();
        this.phase = 'lobby';
        this.game = null;
        this.result = null;
        this.pendingEvents = [];
        this.broadcast(now);
        return;
      }
      case 'leave': {
        this.removeMember(member, now);
        return;
      }
      default:
        return;
    }
  }

  /* ------------------------------------------------------------------ */
  /*                          Déroulement d'une manche                   */
  /* ------------------------------------------------------------------ */

  private startRound(now: number): boolean {
    if (this.members.filter((member) => member.connected).length < 2) return false;

    this.pruneDisconnected();
    this.ensureHost();
    const players = this.members
      .filter((member) => member.connected)
      .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));

    this.phase = 'playing';
    this.result = null;
    for (const member of this.members) {
      member.emote = null;
      member.emoteAt = 0;
      member.lastEmoteAt = 0;
    }
    this.game = new GameEngine({ playerIds: players.map((member) => member.id), now });
    this.pendingEvents = [{ k: 'start' }];
    this.startTicker();
    this.broadcast(now);
    return true;
  }

  private startTicker(): void {
    this.stopTicker();
    this.lastBroadcastAt = 0;
    this.tickTimer = setInterval(() => this.onTick(), TICK_MS);
  }

  private stopTicker(): void {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private onTick(): void {
    if (this.phase !== 'playing' || !this.game) {
      this.stopTicker();
      return;
    }
    const now = Date.now();
    const events = this.game.tick(now);
    if (events.length > 0) this.pendingEvents.push(...events);

    if (this.game.finished) {
      this.finishRound(now);
      return;
    }
    if (this.pendingEvents.length > 0 || now - this.lastBroadcastAt >= BROADCAST_MS) {
      this.broadcast(now);
    }
  }

  private finishRound(now: number): void {
    this.stopTicker();
    if (!this.game) return;
    this.phase = 'results';
    this.result = {
      winnerId: this.game.winnerId,
      endedAt: this.game.endedAt || now,
      reason: this.game.reason ?? 'draw',
    };
    this.ensureHost();
    this.broadcast(now);
  }

  private removeMember(member: Member, now: number): void {
    const index = this.members.indexOf(member);
    if (index >= 0) this.members.splice(index, 1);

    if (member.disconnectTimer !== null) {
      clearTimeout(member.disconnectTimer);
      member.disconnectTimer = null;
    }
    const ws = member.ws;
    member.ws = null;
    member.connected = false;
    if (ws) {
      try {
        ws.close(1000, 'Au revoir');
      } catch {
        // Déjà fermé.
      }
    }

    if (this.members.length === 0) {
      this.resetEmptyRoom();
      return;
    }

    if (this.phase === 'playing' && this.game) {
      const events = this.game.eliminate(member.id, now);
      if (events.length > 0) this.pendingEvents.push(...events);
      if (this.game.finished) {
        this.finishRound(now);
        return;
      }
      this.ensureHost();
      this.broadcast(now);
      return;
    }

    this.ensureHost();
    this.broadcast(now);
  }

  private resetEmptyRoom(): void {
    this.stopTicker();
    this.phase = 'lobby';
    this.hostId = null;
    this.game = null;
    this.result = null;
    this.pendingEvents = [];
  }

  private pruneDisconnected(): void {
    for (let i = this.members.length - 1; i >= 0; i--) {
      const member = this.members[i];
      if (!member || member.connected) continue;
      if (member.disconnectTimer !== null) {
        clearTimeout(member.disconnectTimer);
        member.disconnectTimer = null;
      }
      this.members.splice(i, 1);
    }
  }

  private ensureHost(): void {
    const current = this.members.find((member) => member.id === this.hostId && member.connected);
    if (current) return;
    this.hostId = this.members.find((member) => member.connected)?.id ?? null;
  }

  /* ------------------------------------------------------------------ */
  /*                            Diffusion réseau                         */
  /* ------------------------------------------------------------------ */

  private memberView(member: Member, now: number): MemberView {
    const freshEmote = member.emote !== null && now - member.emoteAt < EMOTE_SHOW_MS;
    return {
      id: member.id,
      name: member.name,
      color: member.color,
      connected: member.connected,
      joinedAt: member.joinedAt,
      emote: freshEmote ? member.emote : null,
      emoteAt: freshEmote ? member.emoteAt : 0,
    };
  }

  private toView(now: number): RoomView {
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      maxPlayers: MAX_PLAYERS,
      members: this.members.map((member) => this.memberView(member, now)),
      game: this.game ? this.game.toView() : null,
      result: this.result ? { ...this.result } : null,
    };
  }

  private sendRaw(ws: WebSocket, payload: string): void {
    try {
      ws.send(payload);
    } catch {
      // Le socket est fermé ; le handler de fermeture s'occupe du ménage.
    }
  }

  private sendMessage(member: Member, message: ServerMessage): void {
    if (!member.ws || !member.connected) return;
    this.sendRaw(member.ws, JSON.stringify(message));
  }

  private sendWelcome(ws: WebSocket, member: Member, now: number): void {
    const room = this.toView(now);
    // La vue complète du welcome sert de base aux patchs suivants pour ce client.
    member.lastView = room;
    const welcome: WelcomeMessage = {
      t: 'welcome',
      you: { playerId: member.id, token: member.token },
      room,
      serverNow: now,
    };
    this.sendRaw(ws, JSON.stringify(welcome));
  }

  private sendError(member: Member, code: ServerErrorCode, message: string): void {
    const payload: ErrorMessage = { t: 'error', code, message };
    this.sendMessage(member, payload);
  }

  /**
   * Diffuse uniquement les changements à chaque joueur connecté.
   * Si rien n'a bougé et qu'aucun événement n'est en attente, aucun octet n'est envoyé.
   */
  private broadcast(now: number): void {
    const events = this.pendingEvents.splice(0, this.pendingEvents.length);
    this.lastBroadcastAt = now;
    const view = this.toView(now);
    for (const member of this.members) {
      if (!member.ws || !member.connected) continue;
      const previous = member.lastView;
      member.lastView = view;

      if (!previous) {
        // Filet de sécurité : sans base connue, on renvoie une vue complète.
        const full: StateMessage = { t: 'state', room: view, events, serverNow: now };
        this.sendRaw(member.ws, JSON.stringify(full));
        continue;
      }

      let patch: RoomPatch | null = null;
      try {
        patch = diffRoom(previous, view);
      } catch {
        // En cas de vue incohérente, on repart d'une base saine au prochain coup.
        const full: StateMessage = { t: 'state', room: view, events, serverNow: now };
        this.sendRaw(member.ws, JSON.stringify(full));
        continue;
      }

      if (!patch && events.length === 0) continue;
      const message: PatchMessage = { t: 'patch', n: now };
      if (events.length > 0) message.e = events;
      if (patch) message.p = patch;
      this.sendRaw(member.ws, JSON.stringify(message));
    }
  }
}
