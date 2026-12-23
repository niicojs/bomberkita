import {
  EMOTES,
  MAX_PLAYERS,
  PLAYER_COLOR_COUNT,
  isEmoteId,
  isValidColor,
  isValidName,
  type EmoteId,
  type ErrorMessage,
  type GameEvent,
  type Phase,
  type RoomSummary,
  type RoomView,
  type WelcomeMessage,
} from '../../shared/protocol.ts';
import { sound } from '../audio/sound.ts';
import {
  clearSession,
  loadProfile,
  loadSession,
  saveProfile,
  saveSession,
  type Profile,
  type RoomSession,
} from '../core/storage.ts';
import { getRoomSummary } from '../net/api.ts';
import { RoomConnection, type ConnectionStatus } from '../net/connection.ts';
import { createEmoteCanvas } from './artUi.ts';
import { button, clear, copyText, div, h, icon, span, toast } from './dom.ts';
import { GameView } from './gameView.ts';
import { IdentityPicker } from './identity.ts';
import { LobbyView } from './lobby.ts';
import type { Page } from './page.ts';
import { ResultsOverlay } from './results.ts';

export interface RoomPageCallbacks {
  onHome: () => void;
}

type Mode = 'loading' | 'join' | 'blocked' | 'lobby' | 'game' | 'error';

const COPY_FEEDBACK_MS = 1700;

function firstFreeColor(taken: readonly number[]): number {
  for (let index = 0; index < PLAYER_COLOR_COUNT; index++) {
    if (!taken.includes(index)) return index;
  }
  return 0;
}

/**
 * Page d'un salon : chargement, écran « rejoindre », salon d'attente, jeu, résultats,
 * reconnexion automatique et gestion des erreurs réseau.
 */
export class RoomPage implements Page {
  private readonly callbacks: RoomPageCallbacks;
  private readonly code: string;
  private readonly autoJoin: boolean;

  private readonly root: HTMLDivElement;
  private readonly contentEl: HTMLDivElement;
  private readonly topbar: HTMLDivElement;
  private readonly codeBtn: HTMLButtonElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly copyLabel: HTMLSpanElement;
  private readonly emotesWrap: HTMLDivElement;
  private readonly emotesBtn: HTMLButtonElement;
  private readonly emotePopover: HTMLDivElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly leaveBtn: HTMLButtonElement;
  private readonly leaveLabel: HTMLSpanElement;
  private readonly leaveIcon: HTMLSpanElement;

  private readonly reconnectOverlay: HTMLDivElement;
  private readonly reconnectText: HTMLParagraphElement;
  private readonly fatalOverlay: HTMLDivElement;
  private readonly fatalMessage: HTMLParagraphElement;
  private readonly resultsOverlay: ResultsOverlay;

  private connection: RoomConnection | null = null;
  private room: RoomView | null = null;
  private selfId: string | null = null;
  private mode: Mode = 'loading';
  private currentPhase: Phase | null = null;
  private profile: Profile;
  private everJoined = false;
  private destroyed = false;

  private joinPicker: IdentityPicker | null = null;
  private lobbyView: LobbyView | null = null;
  private gameView: GameView | null = null;

  private resultsTimer: number | null = null;
  private copyTimer: number | null = null;
  private fatalRetryHandler: (() => void) | null = null;

  private readonly onDocumentPointerDown = (event: PointerEvent): void => {
    if (this.emotePopover.hidden) return;
    if (event.target instanceof Node && this.emotesWrap.contains(event.target)) return;
    this.toggleEmotePopover(false);
  };

  private readonly onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !this.emotePopover.hidden) {
      this.toggleEmotePopover(false);
      this.emotesBtn.focus();
    }
  };

  constructor(
    container: HTMLElement,
    code: string,
    autoJoin: boolean,
    callbacks: RoomPageCallbacks,
  ) {
    this.code = code.toUpperCase();
    this.autoJoin = autoJoin;
    this.callbacks = callbacks;
    this.profile = loadProfile();

    this.contentEl = div('room-content');

    // Barre supérieure.
    this.codeBtn = button('code-button', this.code);
    this.codeBtn.title = 'Copier le lien du salon';
    this.copyLabel = span('btn-label', 'Copier le lien');
    this.copyBtn = button('icon-btn icon-btn--labeled topbar-copy', [
      icon('copy', 17),
      this.copyLabel,
    ]);
    this.copyBtn.title = 'Copier le lien du salon';

    this.emotesBtn = button('icon-btn icon-btn--labeled topbar-emotes', [
      icon('smile', 18),
      span('btn-label', 'Émotes'),
    ]);
    this.emotesBtn.setAttribute('aria-haspopup', 'true');
    this.emotesBtn.setAttribute('aria-expanded', 'false');
    this.emotePopover = div('emote-popover');
    this.emotePopover.hidden = true;
    this.emotePopover.setAttribute('role', 'menu');
    this.emotePopover.setAttribute('aria-label', 'Envoyer une émote');
    for (const emote of EMOTES) {
      const emoteBtn = button('emote-btn emote-btn--pop', [
        createEmoteCanvas(emote.id, 'emote-canvas emote-canvas--btn'),
        span('emote-btn-label', emote.label),
      ]);
      emoteBtn.setAttribute('role', 'menuitem');
      emoteBtn.addEventListener('click', () => {
        this.emitEmote(emote.id);
        this.toggleEmotePopover(false);
      });
      this.emotePopover.append(emoteBtn);
    }
    this.emotesWrap = div('emotes-wrap', this.emotesBtn, this.emotePopover);

    this.muteBtn = button('icon-btn icon-btn--labeled topbar-mute');
    this.leaveIcon = icon('home', 17);
    this.leaveLabel = span('btn-label', 'Accueil');
    this.leaveBtn = button('btn btn--ghost btn--sm topbar-leave', [
      this.leaveIcon,
      this.leaveLabel,
    ]);

    const brand = div('brand brand--small', span('brand-kita', 'KITA'), span('brand-boom', 'BOOM'));
    this.topbar = div(
      'topbar',
      brand,
      div('topbar-room', span('topbar-room-label', 'Salon'), this.codeBtn),
      div('topbar-actions', this.copyBtn, this.emotesWrap, this.muteBtn, this.leaveBtn),
    );

    // Overlay de reconnexion.
    this.reconnectText = h('p', 'overlay-text');
    const reconnectDots = h('span', 'waiting-dots', span('', '.'), span('', '.'), span('', '.'));
    this.reconnectOverlay = div(
      'screen-overlay reconnect-overlay',
      div(
        'overlay-panel pixel-panel',
        div('overlay-spinner', reconnectDots),
        h('h2', 'overlay-title', 'Connexion perdue…'),
        this.reconnectText,
        h('p', 'overlay-sub', 'Ton Kita t’attend, on garde ta place au chaud.'),
      ),
    );
    this.reconnectOverlay.hidden = true;

    // Overlay fatal.
    this.fatalMessage = h('p', 'overlay-text');
    const retryBtn = button(
      'btn btn--primary',
      [icon('refresh', 18), span('btn-label', 'Réessayer')],
      () => this.fatalRetryHandler?.(),
    );
    const homeBtn = button(
      'btn btn--secondary',
      [icon('home', 18), span('btn-label', 'Retour à l’accueil')],
      () => this.goHome(true),
    );
    this.fatalOverlay = div(
      'screen-overlay fatal-overlay',
      div(
        'overlay-panel pixel-panel',
        div('overlay-emoji', createEmoteCanvas('oops', 'emote-canvas emote-canvas--overlay')),
        h('h2', 'overlay-title', 'La connexion est perdue'),
        this.fatalMessage,
        div('overlay-actions', retryBtn, homeBtn),
      ),
    );
    this.fatalOverlay.hidden = true;

    this.resultsOverlay = new ResultsOverlay({
      onReplay: () => {
        sound.sfx('ui');
        this.connection?.send({ t: 'replay' });
      },
      onToLobby: () => {
        sound.sfx('ui');
        this.connection?.send({ t: 'toLobby' });
      },
      onEmote: (id) => this.emitEmote(id),
      onLeave: () => this.leaveRoom(),
    });

    this.root = div(
      'room-page',
      this.topbar,
      this.contentEl,
      this.reconnectOverlay,
      this.fatalOverlay,
      this.resultsOverlay.element,
    );
    container.append(this.root);

    // Écouteurs de la barre supérieure.
    this.copyBtn.addEventListener('click', () => void this.copyLink());
    this.codeBtn.addEventListener('click', () => void this.copyLink());
    this.emotesBtn.addEventListener('click', () => {
      this.toggleEmotePopover(this.emotePopover.hidden === true);
    });
    this.muteBtn.addEventListener('click', () => {
      const muted = sound.toggleMuted();
      this.updateMuteButton();
      if (!muted) sound.sfx('ui');
    });
    this.leaveBtn.addEventListener('click', () => {
      if (this.everJoined) this.leaveRoom();
      else this.goHome(false);
    });

    document.addEventListener('pointerdown', this.onDocumentPointerDown, true);
    document.addEventListener('keydown', this.onDocumentKeyDown);

    this.updateTopbar();
    this.updateMuteButton();
    void this.init();
  }

  /* ------------------------------------------------------------------ */
  /*                           Cycle de vie                              */
  /* ------------------------------------------------------------------ */

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    document.removeEventListener('pointerdown', this.onDocumentPointerDown, true);
    document.removeEventListener('keydown', this.onDocumentKeyDown);
    this.clearResultsTimer();
    if (this.copyTimer) window.clearTimeout(this.copyTimer);
    this.resultsOverlay.destroy();
    this.gameView?.destroy();
    this.lobbyView?.destroy();
    this.connection?.leave();
    this.connection = null;
    this.root.remove();
  }

  private async init(): Promise<void> {
    this.showLoading('Chargement du salon…');
    let summary: RoomSummary | null;
    try {
      summary = await getRoomSummary(this.code);
    } catch (error) {
      if (this.destroyed) return;
      const message =
        error instanceof Error ? error.message : 'Impossible de charger le salon pour le moment.';
      this.showError('Oups, petit accroc…', message, true);
      return;
    }
    if (this.destroyed) return;
    if (!summary) {
      this.showError(
        'Salon introuvable',
        'Ce salon n’existe pas ou a expiré. Vérifie le lien, ou crée une nouvelle partie pour inviter tes amis.',
        false,
      );
      return;
    }

    const session = loadSession(this.code);
    if (session) {
      this.connect(this.profile, session, null, true);
      return;
    }

    if (this.autoJoin && summary.phase === 'lobby' && summary.playerCount < MAX_PLAYERS) {
      const nameOk = isValidName(this.profile.name);
      const colorOk =
        isValidColor(this.profile.color) && !summary.takenColors.includes(this.profile.color);
      if (nameOk && colorOk) {
        this.connect(this.profile, null, null, false);
        return;
      }
    }

    const notice =
      this.autoJoin && summary.phase === 'lobby'
        ? 'Vérifie ton pseudo et choisis une couleur libre pour rejoindre le salon.'
        : null;
    this.showJoin(summary, notice, null);
  }

  /* ------------------------------------------------------------------ */
  /*                           Connexion réseau                          */
  /* ------------------------------------------------------------------ */

  private connect(
    profile: Profile,
    session: RoomSession | null,
    picker: IdentityPicker | null,
    isReconnect: boolean,
  ): void {
    this.connection?.dispose();
    this.connection = null;
    this.selfId = null;
    this.room = null;
    this.currentPhase = null;
    this.everJoined = false;
    this.joinPicker = picker;

    if (picker) {
      picker.setBusy(true, 'Connexion…');
    } else {
      this.showLoading(isReconnect ? 'Reconnexion au salon…' : 'Connexion au salon…');
    }

    const conn = new RoomConnection({
      code: this.code,
      name: isValidName(profile.name) ? profile.name : 'Kita',
      color: isValidColor(profile.color) ? profile.color : 0,
      session,
      onWelcome: (message, resumed) => this.onWelcome(conn, message, resumed),
      onState: (room, events, serverNow) => this.onState(conn, room, events, serverNow),
      onNotice: (error) => this.onNotice(error),
      onJoinError: (error) => this.onJoinError(conn, error),
      onReconnectError: (error) => this.onReconnectError(conn, error),
      onStatus: (status, attempt) => this.onStatus(conn, status, attempt),
    });
    this.connection = conn;
    conn.start();
  }

  private onWelcome(conn: RoomConnection, message: WelcomeMessage, resumed: boolean): void {
    if (this.destroyed || conn !== this.connection) return;
    const wasReconnecting = this.reconnectOverlay.classList.contains('is-visible');

    saveSession(this.code, { playerId: message.you.playerId, token: message.you.token });
    this.selfId = message.you.playerId;
    this.everJoined = true;
    this.joinPicker = null;
    this.hideFatalOverlay();
    this.hideReconnectOverlay();
    this.room = message.room;

    const me = message.room.members.find((member) => member.id === this.selfId);
    if (me && isValidName(me.name) && isValidColor(me.color)) {
      this.profile = { name: me.name, color: me.color };
      saveProfile(this.profile);
    }

    this.updateTopbar();
    const now = conn.clock.now();
    if (message.room.phase === 'lobby') {
      this.mountLobby(message.room, now);
    } else {
      this.mountGame(message.room, now, true);
    }

    if (resumed || wasReconnecting) toast('Reconnexion réussie !', 'success');
    if (this.mode === 'game' && message.room.phase === 'playing') {
      this.gameView?.resendInput();
    }
  }

  private onState(
    conn: RoomConnection,
    room: RoomView,
    events: GameEvent[],
    _serverNow: number,
  ): void {
    if (this.destroyed || conn !== this.connection || !this.selfId) return;
    const now = conn.clock.now();
    const previousPhase = this.currentPhase;
    this.room = room;
    this.playEventSounds(events);

    if (!room.members.some((member) => member.id === this.selfId)) {
      this.showReconnectFailed(
        'Tu n’es plus dans ce salon. Reviens à l’accueil pour en rejoindre un autre.',
      );
      return;
    }

    if (room.phase === 'lobby') {
      if (this.mode !== 'lobby' || !this.lobbyView) {
        this.mountLobby(room, now);
      } else {
        this.lobbyView.update(room, this.selfId, now);
        this.currentPhase = 'lobby';
      }
      return;
    }

    // On arrive en jeu sans vue de jeu (cas rare) : on la construit.
    if (this.mode !== 'game' || !this.gameView) {
      this.mountGame(room, now, false);
      if (previousPhase !== 'results') {
        if (room.phase === 'results') {
          sound.setScene('results');
          this.playResultsJingle(room.result?.winnerId ?? null);
        } else {
          sound.setScene('battle');
          sound.sfx('start');
        }
      }
      this.toggleEmotePopover(false);
      this.currentPhase = room.phase;
      return;
    }

    this.gameView.update(room, events);

    if (room.phase === 'results') {
      this.toggleEmotePopover(false);
      if (previousPhase !== 'results') {
        this.onRoundFinished(room);
      } else if (this.resultsOverlay.isVisible) {
        this.resultsOverlay.update(room, this.selfId, now, events);
      }
    } else if (previousPhase === 'results') {
      this.clearResultsTimer();
      this.hideResultsOverlay();
      sound.setScene('battle');
      sound.sfx('start');
    } else if (previousPhase === 'lobby') {
      sound.setScene('battle');
      sound.sfx('start');
    } else if (this.resultsOverlay.isVisible) {
      this.resultsOverlay.update(room, this.selfId, now, events);
    }

    this.currentPhase = room.phase;
  }

  private onNotice(error: ErrorMessage): void {
    if (this.destroyed) return;
    // Erreur non fatale (couleur prise entre-temps, pas assez de joueurs, pas hôte…) :
    // un simple toast suffit, l'état du salon continue d'être diffusé normalement.
    toast(error.message, 'error');
    sound.sfx('error');
  }

  private onJoinError(conn: RoomConnection, error: ErrorMessage): void {
    if (this.destroyed || conn !== this.connection) return;
    sound.sfx('error');
    this.connection = null;

    const picker = this.joinPicker;
    // Session expirée ou refus serveur : inutile de la retenter. En cas de souci réseau,
    // on la conserve pour pouvoir se reconnecter après rechargement.
    if (!picker && error.code !== 'SERVER_ERROR') clearSession(this.code);
    if (picker && this.mode === 'join') {
      if (error.code === 'BAD_NAME') {
        picker.setBusy(false);
        picker.showError(error.message);
        return;
      }
      const typed = { name: picker.getName(), color: picker.getColor() };
      picker.setBusy(false);
      void this.refreshAfterError(error.message, typed);
      return;
    }
    void this.refreshAfterError(error.message, null);
  }

  private onReconnectError(conn: RoomConnection, error: ErrorMessage): void {
    if (this.destroyed || conn !== this.connection) return;
    sound.sfx('error');
    this.connection = null;
    this.showReconnectFailed(error.message);
  }

  private onStatus(conn: RoomConnection, status: ConnectionStatus, attempt: number): void {
    if (this.destroyed || conn !== this.connection) return;
    if (status === 'reconnecting' && this.everJoined) {
      this.showReconnectOverlay(attempt);
    } else if (status === 'online' || status === 'failed') {
      this.hideReconnectOverlay();
    }
  }

  /** Recharge le résumé du salon après un refus (couleur prise, partie lancée, etc.). */
  private async refreshAfterError(
    notice: string | null,
    typed: { name: string; color: number } | null,
  ): Promise<void> {
    let summary: RoomSummary | null;
    try {
      summary = await getRoomSummary(this.code);
    } catch (error) {
      if (this.destroyed) return;
      const message =
        error instanceof Error
          ? error.message
          : 'Connexion impossible. Vérifie ton réseau puis réessaie.';
      this.showError('Connexion impossible', message, true);
      return;
    }
    if (this.destroyed) return;
    if (!summary) {
      this.showError(
        'Salon introuvable',
        'Ce salon n’existe plus. Reviens à l’accueil pour créer une nouvelle partie.',
        false,
      );
      return;
    }
    this.showJoin(summary, notice, typed);
  }

  /* ------------------------------------------------------------------ */
  /*                           Écrans de contenu                         */
  /* ------------------------------------------------------------------ */

  private showLoading(message: string): void {
    this.mode = 'loading';
    this.teardownRoomViews();
    this.joinPicker = null;
    clear(this.contentEl);
    this.contentEl.append(
      div(
        'center-screen',
        div(
          'loading-card pixel-panel',
          div('loading-orbit', createEmoteCanvas('oops', 'emote-canvas emote-canvas--loading')),
          h('p', 'loading-text', message),
          div('loading-bar', span('loading-bar-fill')),
        ),
      ),
    );
    this.updateTopbar();
  }

  private showError(title: string, message: string, retryable: boolean): void {
    this.mode = 'error';
    this.teardownRoomViews();
    this.joinPicker = null;
    if (!retryable) clearSession(this.code);
    clear(this.contentEl);
    const actions: HTMLElement[] = [];
    if (retryable) {
      actions.push(
        button('btn btn--primary', [icon('refresh', 18), span('btn-label', 'Réessayer')], () =>
          window.location.reload(),
        ),
      );
    }
    actions.push(
      button(
        'btn btn--secondary',
        [icon('home', 18), span('btn-label', 'Retour à l’accueil')],
        () => this.goHome(false),
      ),
    );
    this.contentEl.append(
      div(
        'center-screen',
        div(
          'error-card pixel-panel',
          div('error-art', createEmoteCanvas('oops', 'emote-canvas emote-canvas--error')),
          h('h1', 'error-title', title),
          h('p', 'error-message', message),
          div('error-actions', actions),
        ),
      ),
    );
    this.updateTopbar();
  }

  /** Affiche l'écran « rejoindre » ou un écran bloqué selon l'état du salon. */
  private showJoin(
    summary: RoomSummary,
    notice: string | null,
    typed: { name: string; color: number } | null,
  ): void {
    this.teardownRoomViews();
    clear(this.contentEl);

    const blocked = summary.phase !== 'lobby' || summary.playerCount >= MAX_PLAYERS;
    this.mode = blocked ? 'blocked' : 'join';
    const panel = div('join-panel pixel-panel');

    const header = div(
      'join-head',
      h('p', 'eyebrow', 'Kita Boom'),
      h('h1', 'join-title', 'Salon ', span('code-chip', summary.code)),
      h(
        'p',
        'join-sub',
        summary.hostName
          ? `Hébergé par ${summary.hostName} · ${summary.playerCount}/${summary.maxPlayers} Kitas`
          : `${summary.playerCount}/${summary.maxPlayers} Kitas dans le salon`,
      ),
    );

    if (notice) panel.append(div('form-notice', icon('info', 16), span('', notice)));

    if (blocked) {
      const full = summary.playerCount >= MAX_PLAYERS && summary.phase === 'lobby';
      const title = full
        ? 'Ce salon est complet'
        : summary.phase === 'playing'
          ? 'Une manche est en cours'
          : 'La manche vient de se terminer';
      const message = full
        ? 'Les 4 places sont déjà prises. Demande à l’hôte de créer un nouveau salon, ou crée le tien !'
        : summary.phase === 'playing'
          ? 'Les Kitas sont en train de s’en mettre plein la figure. Attends que l’hôte revienne au salon et rouvre les inscriptions.'
          : 'Demande à l’hôte de revenir au salon pour accueillir de nouveaux Kitas.';
      panel.append(
        header,
        div(
          'join-blocked',
          div(
            'join-blocked-art',
            createEmoteCanvas(
              summary.phase === 'playing' ? 'angry' : 'oops',
              'emote-canvas emote-canvas--error',
            ),
          ),
          h('h2', 'join-blocked-title', title),
          h('p', 'join-blocked-text', message),
        ),
        div(
          'join-blocked-actions',
          button(
            'btn btn--primary btn--lg',
            [icon('home', 20), span('btn-label', 'Créer ma propre partie')],
            () => this.goHome(false),
          ),
          button(
            'btn btn--ghost',
            [icon('refresh', 18), span('btn-label', 'Vérifier à nouveau')],
            () => {
              void this.refreshAfterError(null, typed);
            },
          ),
        ),
      );
      this.joinPicker = null;
      this.contentEl.append(div('center-screen', panel));
      this.updateTopbar();
      return;
    }

    const taken = summary.takenColors;
    const wantedName = typed?.name ?? this.profile.name;
    let wantedColor = typed?.color ?? this.profile.color;
    if (!isValidColor(wantedColor) || taken.includes(wantedColor)) {
      wantedColor = firstFreeColor(taken);
    }

    const picker = new IdentityPicker({
      idPrefix: 'join',
      initialName: wantedName,
      initialColor: wantedColor,
      takenColors: taken,
      submitLabel: 'Rejoindre le salon',
      submitIcon: 'play',
      hint:
        summary.playerCount === 0
          ? 'Tu seras le premier Kita de ce salon : tu en deviendras l’hôte.'
          : 'Choisis une couleur encore libre. Ton pseudo et ta couleur seront mémorisés ici.',
      onSubmit: (profile) => this.handleJoinSubmit(profile),
    });
    this.joinPicker = picker;
    panel.append(header, picker.element);
    this.contentEl.append(div('center-screen', panel));
    this.updateTopbar();
  }

  private handleJoinSubmit(profile: Profile): void {
    const picker = this.joinPicker;
    if (!picker) return;
    this.profile = profile;
    saveProfile(profile);
    sound.sfx('ui');
    this.connect(profile, null, picker, false);
  }

  private teardownRoomViews(): void {
    this.clearResultsTimer();
    this.resultsOverlay.hide();
    this.gameView?.destroy();
    this.gameView = null;
    this.lobbyView?.destroy();
    this.lobbyView = null;
  }

  /* ------------------------------------------------------------------ */
  /*                        Salon, jeu & résultats                       */
  /* ------------------------------------------------------------------ */

  private mountLobby(room: RoomView, now: number): void {
    this.clearResultsTimer();
    this.resultsOverlay.hide();
    this.gameView?.destroy();
    this.gameView = null;
    this.joinPicker = null;

    if (!this.lobbyView) {
      this.lobbyView = new LobbyView(this.code, {
        onStart: () => {
          sound.sfx('ui');
          this.connection?.send({ t: 'start' });
        },
        onSetColor: (color) => {
          sound.sfx('ui');
          this.connection?.send({ t: 'setColor', color });
        },
      });
    }
    this.mode = 'lobby';
    this.currentPhase = 'lobby';
    clear(this.contentEl);
    this.contentEl.append(this.lobbyView.element);
    this.lobbyView.update(room, this.selfId ?? '', now);
    sound.setScene('menu');
    this.updateTopbar();
    window.scrollTo(0, 0);
  }

  private mountGame(room: RoomView, now: number, initial: boolean): void {
    this.clearResultsTimer();
    this.resultsOverlay.hide();
    this.lobbyView?.destroy();
    this.lobbyView = null;
    this.joinPicker = null;

    this.gameView?.destroy();
    this.gameView = new GameView(
      this.code,
      this.selfId ?? '',
      () => this.connection?.clock.now() ?? Date.now(),
      {
        onInput: (dir) => {
          this.connection?.send({ t: 'input', dir });
        },
        onBomb: () => {
          this.connection?.send({ t: 'bomb' });
        },
      },
    );
    this.mode = 'game';
    this.currentPhase = room.phase;
    clear(this.contentEl);
    this.contentEl.append(this.gameView.element);
    this.gameView.reset(room);
    this.updateTopbar();
    window.scrollTo(0, 0);

    if (room.phase === 'results') {
      sound.setScene('results');
      this.scheduleResults(room, initial, now);
    } else {
      sound.setScene('battle');
    }
  }

  private onRoundFinished(room: RoomView): void {
    sound.setScene('results');
    this.playResultsJingle(room.result?.winnerId ?? null);
    this.scheduleResults(room, false, this.connection?.clock.now() ?? Date.now());
  }

  private playResultsJingle(winnerId: string | null): void {
    if (winnerId && winnerId === this.selfId) sound.sfx('victory');
    else sound.sfx('defeat');
  }

  private scheduleResults(room: RoomView, initial: boolean, now: number): void {
    this.clearResultsTimer();
    if (!room.result) return;
    const endedAt = room.result.endedAt;
    const untilReveal = endedAt + 900 - now;
    const delay = initial
      ? Math.min(5000, Math.max(200, untilReveal))
      : Math.min(5000, Math.max(250, untilReveal));
    this.resultsTimer = window.setTimeout(() => {
      this.resultsTimer = null;
      if (this.destroyed) return;
      const current = this.room;
      if (!current || current.phase !== 'results' || !current.result) return;
      if (current.result.endedAt !== endedAt || !this.selfId) return;
      this.resultsOverlay.show(current, this.selfId);
    }, delay);
  }

  private clearResultsTimer(): void {
    if (this.resultsTimer !== null) {
      window.clearTimeout(this.resultsTimer);
      this.resultsTimer = null;
    }
  }

  private hideResultsOverlay(): void {
    this.resultsOverlay.hide();
  }

  private playEventSounds(events: readonly GameEvent[]): void {
    for (const event of events) {
      switch (event.k) {
        case 'bomb':
          sound.sfx('bomb');
          break;
        case 'boom':
          sound.sfx('explosion');
          break;
        case 'powerup':
          sound.sfx('powerup');
          break;
        case 'death':
          sound.sfx('death');
          break;
        case 'emote':
          sound.sfx('emote');
          break;
        default:
          break;
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /*                          Overlays & topbar                          */
  /* ------------------------------------------------------------------ */

  private showReconnectOverlay(attempt: number): void {
    this.reconnectText.textContent = `On tente de te reconnecter au salon (tentative ${attempt})…`;
    this.reconnectOverlay.hidden = false;
    requestAnimationFrame(() => this.reconnectOverlay.classList.add('is-visible'));
  }

  private hideReconnectOverlay(): void {
    this.reconnectOverlay.classList.remove('is-visible');
    window.setTimeout(() => {
      if (!this.reconnectOverlay.classList.contains('is-visible')) {
        this.reconnectOverlay.hidden = true;
      }
    }, 180);
  }

  private showReconnectFailed(message: string): void {
    this.hideReconnectOverlay();
    this.clearResultsTimer();
    this.hideResultsOverlay();
    this.gameView?.destroy();
    this.gameView = null;
    this.lobbyView?.destroy();
    this.lobbyView = null;
    this.fatalMessage.textContent = message;
    this.fatalRetryHandler = () => window.location.reload();
    this.fatalOverlay.hidden = false;
    requestAnimationFrame(() => this.fatalOverlay.classList.add('is-visible'));
    this.toggleEmotePopover(false);
  }

  private hideFatalOverlay(): void {
    this.fatalOverlay.classList.remove('is-visible');
    this.fatalOverlay.hidden = true;
  }

  private updateTopbar(): void {
    const joined = this.everJoined;
    this.emotesWrap.hidden = !joined;
    if (!joined) this.toggleEmotePopover(false);
    this.leaveLabel.textContent = joined ? 'Quitter' : 'Accueil';
    clear(this.leaveIcon);
    const nextIcon = icon(joined ? 'leave' : 'home', 17);
    if (nextIcon.firstChild) this.leaveIcon.append(nextIcon.firstChild);
    this.codeBtn.textContent = this.code;
  }

  private updateMuteButton(): void {
    const muted = sound.isMuted();
    clear(this.muteBtn);
    this.muteBtn.append(
      icon(muted ? 'soundOff' : 'soundOn', 18),
      span('btn-label', muted ? 'Muet' : 'Son'),
    );
    this.muteBtn.setAttribute('aria-label', muted ? 'Activer le son' : 'Couper le son');
    this.muteBtn.setAttribute('aria-pressed', String(muted));
    this.muteBtn.classList.toggle('is-muted', muted);
  }

  private toggleEmotePopover(open: boolean): void {
    if (open && !this.everJoined) return;
    this.emotePopover.hidden = !open;
    this.emotesBtn.setAttribute('aria-expanded', String(open));
    this.emotesWrap.classList.toggle('is-open', open);
  }

  private emitEmote(id: EmoteId): void {
    if (!isEmoteId(id) || !this.connection || !this.everJoined) return;
    const sent = this.connection.send({ t: 'emote', id });
    if (!sent) toast('Connexion en cours…', 'info', 1400);
  }

  private async copyLink(): Promise<void> {
    const url = `${window.location.origin}/salon/${this.code}`;
    const ok = await copyText(url);
    if (!ok) {
      toast('Copie impossible. Sélectionne le lien dans le salon et copie-le à la main.', 'error');
      return;
    }
    toast('Lien du salon copié !', 'success');
    if (this.copyTimer) window.clearTimeout(this.copyTimer);
    this.copyLabel.textContent = 'Copié !';
    clear(this.copyBtn);
    this.copyBtn.append(icon('check', 17), this.copyLabel);
    this.copyBtn.classList.add('is-done');
    this.copyTimer = window.setTimeout(() => {
      this.copyTimer = null;
      this.copyLabel.textContent = 'Copier le lien';
      clear(this.copyBtn);
      this.copyBtn.append(icon('copy', 17), this.copyLabel);
      this.copyBtn.classList.remove('is-done');
    }, COPY_FEEDBACK_MS);
  }

  private leaveRoom(): void {
    sound.sfx('ui');
    this.connection?.leave();
    this.connection = null;
    clearSession(this.code);
    this.callbacks.onHome();
  }

  private goHome(clearSavedSession: boolean): void {
    if (clearSavedSession) clearSession(this.code);
    this.connection?.leave();
    this.connection = null;
    this.callbacks.onHome();
  }
}
