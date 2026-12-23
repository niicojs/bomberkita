import type {
  ClientMessage,
  ErrorMessage,
  GameEvent,
  RoomView,
  ServerMessage,
  WelcomeMessage,
} from '../../shared/protocol.ts';
import { applyRoomPatch } from '../../shared/sync.ts';
import { ServerClock } from '../core/clock.ts';
import type { RoomSession } from '../core/storage.ts';

export type ConnectionStatus = 'connecting' | 'online' | 'reconnecting' | 'closed' | 'failed';

export interface ConnectionHandlers {
  onWelcome(message: WelcomeMessage, resumed: boolean): void;
  onState(room: RoomView, events: GameEvent[], serverNow: number): void;
  /** Erreur non fatale pendant une partie (ex. « seul l'hôte peut… »). */
  onNotice(error: ErrorMessage): void;
  /** Impossible de rejoindre le salon (avant le premier welcome). */
  onJoinError(error: ErrorMessage): void;
  /** Impossible de se reconnecter après une coupure. */
  onReconnectError(error: ErrorMessage): void;
  onStatus(status: ConnectionStatus, attempt: number): void;
}

export interface RoomConnectionOptions extends ConnectionHandlers {
  code: string;
  name: string;
  color: number;
  session: RoomSession | null;
}

type Phase = 'joining' | 'joined' | 'reconnecting' | 'closed' | 'failed';

const RECONNECT_DELAYS = [350, 700, 1100, 1600, 2200, 2800, 3200, 3200];
/** Doit rester inférieur au délai de grâce serveur (15 s). */
const RECONNECT_WINDOW_MS = 14_000;
const HEARTBEAT_MS = 2000;
const PING_EVERY_MS = 5000;
const DEAD_AFTER_MS = 12_000;

function networkError(message: string): ErrorMessage {
  return { t: 'error', code: 'SERVER_ERROR', message };
}

function parseServerMessage(raw: unknown): ServerMessage | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as { t?: unknown };
    if (!parsed || typeof parsed !== 'object' || typeof parsed.t !== 'string') return null;
    return parsed as ServerMessage;
  } catch {
    return null;
  }
}

/**
 * Connexion WebSocket à un salon, avec reconnexion automatique pendant la fenêtre de grâce,
 * heartbeat applicatif et horloge serveur.
 */
export class RoomConnection {
  readonly clock = new ServerClock();

  private readonly opts: RoomConnectionOptions;
  private ws: WebSocket | null = null;
  private phase: Phase = 'joining';
  private session: RoomSession | null;
  private everJoined = false;
  private welcomed = false;
  private attempt = 0;
  private offlineSince = 0;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private lastMessageAt = 0;
  private lastPingAt = 0;
  /** Dernière vue complète/patchée connue du client. */
  private room: RoomView | null = null;

  private readonly onVisibility = (): void => {
    if (document.visibilityState === 'visible' && this.phase === 'reconnecting') {
      this.tryReconnectNow();
    }
  };

  constructor(options: RoomConnectionOptions) {
    this.opts = options;
    this.session = options.session;
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  get status(): ConnectionStatus {
    switch (this.phase) {
      case 'joining':
        return 'connecting';
      case 'joined':
        return 'online';
      case 'reconnecting':
        return 'reconnecting';
      case 'closed':
        return 'closed';
      default:
        return 'failed';
    }
  }

  get isOnline(): boolean {
    return this.phase === 'joined' && this.welcomed;
  }

  start(): void {
    if (this.phase !== 'joining') return;
    this.emitStatus('connecting', 0);
    this.openSocket();
  }

  send(message: ClientMessage): boolean {
    if (!this.isOnline || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  /** Quitte volontairement le salon : prévient le serveur et ne se reconnecte pas. */
  leave(): void {
    const ws = this.ws;
    if (ws && this.welcomed && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ t: 'leave' } satisfies ClientMessage));
      } catch {
        // Rien à faire.
      }
    }
    this.shutdown('closed');
  }

  /** Ferme la connexion sans message ni notification (démontage de page). */
  dispose(): void {
    this.shutdown('closed');
  }

  /* ------------------------------------------------------------------ */

  private emitStatus(status: ConnectionStatus, attempt: number): void {
    this.opts.onStatus(status, attempt);
  }

  private shutdown(phase: 'closed' | 'failed'): void {
    this.phase = phase;
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.clearReconnectTimer();
    this.stopHeartbeat();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      try {
        ws.close(1000);
      } catch {
        // Déjà fermé.
      }
    }
    if (phase === 'closed') this.emitStatus('closed', 0);
  }

  private buildSocketUrl(): string {
    const params = new URLSearchParams({
      name: this.opts.name,
      color: String(this.opts.color),
    });
    if (this.session) {
      params.set('playerId', this.session.playerId);
      params.set('token', this.session.token);
    }
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/api/rooms/${this.opts.code}/ws?${params.toString()}`;
  }

  private openSocket(): void {
    this.welcomed = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.buildSocketUrl());
    } catch {
      // Échec synchrone improbable (URL invalide) : on traite comme une fermeture réseau.
      if (this.phase === 'joining') {
        this.failWithJoinError(
          networkError('Connexion impossible. Vérifie ton réseau puis réessaie.'),
        );
      } else {
        this.scheduleReconnect();
      }
      return;
    }
    this.ws = ws;

    ws.onmessage = (event: MessageEvent) => {
      if (this.ws !== ws) return;
      const message = parseServerMessage(event.data);
      if (message) this.handleMessage(message);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopHeartbeat();
      this.handleUnexpectedClose();
    };
    ws.onerror = () => {
      // L'événement `close` suit toujours et gère la reconnexion.
    };
  }

  private handleMessage(message: ServerMessage): void {
    this.lastMessageAt = performance.now();

    switch (message.t) {
      case 'welcome': {
        if (this.welcomed) return;
        const resumed = this.everJoined || this.phase === 'reconnecting';
        this.welcomed = true;
        this.everJoined = true;
        this.phase = 'joined';
        this.attempt = 0;
        this.offlineSince = 0;
        this.clearReconnectTimer();
        this.session = { playerId: message.you.playerId, token: message.you.token };
        this.room = message.room;
        this.clock.reset(message.serverNow);
        this.startHeartbeat();
        this.opts.onWelcome(message, resumed);
        this.emitStatus('online', 0);
        return;
      }
      case 'state': {
        if (!this.welcomed) return;
        this.room = message.room;
        this.opts.onState(message.room, message.events ?? [], message.serverNow);
        return;
      }
      case 'patch': {
        if (!this.welcomed || !this.room) return;
        if (message.p) {
          try {
            this.room = applyRoomPatch(this.room, message.p);
          } catch {
            // Patch incohérent : on ignore, le prochain welcome complet recalera l'état.
            return;
          }
        }
        this.opts.onState(this.room, message.e ?? [], message.n);
        return;
      }
      case 'pong': {
        if (typeof message.at === 'number' && typeof message.now === 'number') {
          this.clock.addPong(message.at, message.now);
        }
        return;
      }
      case 'error': {
        this.handleServerError(message);
        return;
      }
      default:
        return;
    }
  }

  private handleServerError(error: ErrorMessage): void {
    if (this.welcomed) {
      this.opts.onNotice(error);
      return;
    }

    // Refus avant welcome : la session de reconnexion est peut-être expirée.
    if (this.phase === 'reconnecting' || this.everJoined) {
      this.failWithReconnectError(error);
    } else {
      this.failWithJoinError(error);
    }
  }

  private failWithJoinError(error: ErrorMessage): void {
    this.shutdown('failed');
    this.emitStatus('failed', 0);
    this.opts.onJoinError(error);
  }

  private failWithReconnectError(error: ErrorMessage): void {
    this.shutdown('failed');
    this.emitStatus('failed', 0);
    this.opts.onReconnectError(error);
  }

  private handleUnexpectedClose(): void {
    if (this.phase === 'closed' || this.phase === 'failed') return;

    if (this.phase === 'joining') {
      this.failWithJoinError(
        networkError('Connexion impossible. Vérifie ton réseau puis réessaie.'),
      );
      return;
    }
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    const now = performance.now();
    if (this.phase !== 'reconnecting') {
      this.phase = 'reconnecting';
      this.offlineSince = now;
      this.attempt = 0;
    }
    this.clearReconnectTimer();

    if (now - this.offlineSince > RECONNECT_WINDOW_MS || this.attempt >= RECONNECT_DELAYS.length) {
      this.failWithReconnectError(
        networkError('La connexion au salon est perdue. Reviens à l’accueil pour réessayer.'),
      );
      return;
    }

    const delay = RECONNECT_DELAYS[this.attempt] ?? 3000;
    this.attempt += 1;
    this.emitStatus('reconnecting', this.attempt);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.phase === 'reconnecting') this.openSocket();
    }, delay);
  }

  private tryReconnectNow(): void {
    if (this.phase !== 'reconnecting') return;
    if (performance.now() - this.offlineSince > RECONNECT_WINDOW_MS) return;
    if (this.attempt >= RECONNECT_DELAYS.length) return;
    this.clearReconnectTimer();
    this.attempt += 1;
    this.openSocket();
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  /* ------------------------------------------------------------------ */
  /*                              Heartbeat                              */
  /* ------------------------------------------------------------------ */

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.lastMessageAt = performance.now();
    this.lastPingAt = 0;
    this.heartbeatTimer = window.setInterval(() => this.heartbeat(), HEARTBEAT_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private heartbeat(): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN || !this.welcomed) return;
    const now = performance.now();

    if (now - this.lastMessageAt > DEAD_AFTER_MS) {
      // Le serveur ne répond plus : on force la reconnexion.
      this.ws = null;
      this.stopHeartbeat();
      ws.onclose = null;
      ws.onmessage = null;
      try {
        ws.close();
      } catch {
        // Rien à faire.
      }
      this.scheduleReconnect();
      return;
    }

    if (now - this.lastPingAt >= PING_EVERY_MS) {
      this.lastPingAt = now;
      try {
        ws.send(JSON.stringify({ t: 'ping', at: now } satisfies ClientMessage));
      } catch {
        // La fermeture du socket déclenchera la reconnexion.
      }
    }
  }
}
