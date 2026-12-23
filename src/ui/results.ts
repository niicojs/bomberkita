import {
  EMOTES,
  EMOTE_SHOW_MS,
  MAX_PLAYERS,
  emoteLabel,
  playerColor,
  type EmoteId,
  type GameEvent,
  type MemberView,
  type RoomView,
} from '../../shared/protocol.ts';
import { createBombCanvas, createEmoteCanvas, createKitaCanvas } from './artUi.ts';
import { button, clear, div, h, icon, span } from './dom.ts';

export interface ResultsCallbacks {
  onReplay: () => void;
  onToLobby: () => void;
  onEmote: (id: EmoteId) => void;
  onLeave: () => void;
}

/** Fenêtre de fin de manche : vainqueur, bilan, émotes et actions de l'hôte. */
export class ResultsOverlay {
  readonly element: HTMLDivElement;

  private readonly panel: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly reactionsEl: HTMLDivElement;
  private readonly actionsEl: HTMLDivElement;
  private readonly cb: ResultsCallbacks;

  private visible = false;
  private signature = '';
  private selfId = '';
  private room: RoomView | null = null;
  private reactionTimers = new Map<string, number>();

  constructor(callbacks: ResultsCallbacks) {
    this.cb = callbacks;
    this.bodyEl = div('results-body');
    this.reactionsEl = div('results-reactions');
    this.reactionsEl.setAttribute('aria-live', 'polite');
    this.actionsEl = div('results-actions');
    this.panel = div('results-modal pixel-panel', this.bodyEl, this.reactionsEl, this.actionsEl);
    this.panel.tabIndex = -1;
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-modal', 'true');
    this.panel.setAttribute('aria-labelledby', 'results-title');
    this.element = div('results-backdrop', this.panel);
    this.element.hidden = true;

    this.panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const focusables = Array.from(
        this.panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]):not([tabindex="-1"]), [href], input, [tabindex="0"]',
        ),
      );
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === this.panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  get isVisible(): boolean {
    return this.visible;
  }

  show(room: RoomView, selfId: string): void {
    this.room = room;
    this.selfId = selfId;
    this.signature = '';
    if (!this.visible) {
      this.visible = true;
      this.element.hidden = false;
      // Laisse le navigateur peindre l'état initial pour jouer la transition.
      requestAnimationFrame(() => this.element.classList.add('is-visible'));
    }
    this.update(room, selfId, 0, []);
    window.setTimeout(() => {
      if (!this.visible) return;
      const primary = this.panel.querySelector<HTMLElement>('[data-autofocus]');
      (primary ?? this.panel).focus({ preventScroll: true });
    }, 30);
  }

  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.element.classList.remove('is-visible');
    window.setTimeout(() => {
      if (!this.visible) this.element.hidden = true;
    }, 180);
    this.clearReactionTimers();
    clear(this.reactionsEl);
  }

  destroy(): void {
    this.clearReactionTimers();
    this.visible = false;
    this.element.remove();
  }

  update(room: RoomView, selfId: string, now: number, events: readonly GameEvent[]): void {
    this.room = room;
    this.selfId = selfId;
    if (!this.visible) return;

    const signature = this.buildSignature(room, selfId);
    if (signature !== this.signature) {
      this.signature = signature;
      this.rebuild(room, selfId);
    }

    // Réactions des joueurs (émotes).
    const nowMs = now || Date.now();
    for (const event of events) {
      if (event.k === 'emote') this.pushReaction(event.pid, event.id);
    }
    for (const member of room.members) {
      if (!member.emote || member.emoteAt <= 0) continue;
      if (nowMs - member.emoteAt >= EMOTE_SHOW_MS) continue;
      // Si l'événement d'émote n'a pas été reçu (ex. reconnexion), on affiche quand même la bulle.
      if (!events.some((event) => event.k === 'emote' && event.pid === member.id)) {
        this.pushReaction(member.id, member.emote);
      }
    }
  }

  private buildSignature(room: RoomView, selfId: string): string {
    const game = room.game;
    return JSON.stringify({
      selfId,
      hostId: room.hostId,
      result: room.result,
      members: room.members.map((member) => [
        member.id,
        member.name,
        member.color,
        member.connected ? 1 : 0,
      ]),
      players: game?.players.map((player) => [
        player.id,
        player.alive ? 1 : 0,
        player.blocksDestroyed,
      ]),
    });
  }

  private rebuild(room: RoomView, selfId: string): void {
    const game = room.game;
    const result = room.result;
    const winnerId = result?.winnerId ?? null;
    const winner = winnerId
      ? (room.members.find((member) => member.id === winnerId) ?? null)
      : null;
    const drew = result?.reason === 'draw' || winnerId === null;
    const selfMember = room.members.find((member) => member.id === selfId);

    clear(this.bodyEl);
    this.bodyEl.append(h('p', 'eyebrow results-eyebrow', 'Manche terminée'));

    if (drew) {
      const drawTitle = h('h2', 'results-title results-title--draw', 'Match nul !');
      drawTitle.id = 'results-title';
      this.bodyEl.append(
        drawTitle,
        h(
          'p',
          'results-sub',
          'Tout le monde a explosé en même temps. Personne ne remporte la manche !',
        ),
        div(
          'results-winner',
          div('results-winner-glow results-winner-glow--draw'),
          createBombCanvas('bomb-canvas results-kita'),
        ),
      );
    } else if (winner) {
      const color = playerColor(winner.color);
      const title = winner.id === selfId ? 'Victoire !' : `${winner.name} gagne !`;
      const glow = div('results-winner-glow');
      glow.style.setProperty('--glow', color.hex);
      const kita = createKitaCanvas(winner.color, {
        className: 'kita-canvas results-kita',
      });
      const caption = div(
        'results-winner-caption',
        span('tag tag--host', [icon('crown', 14), span('', 'Vainqueur')]),
        span('results-winner-name', winner.name),
        winner.id === selfId ? span('tag tag--self', 'toi') : null,
      );
      const winTitle = h(
        'h2',
        `results-title${winner.id === selfId ? ' results-title--self' : ''}`,
        title,
      );
      winTitle.id = 'results-title';
      this.bodyEl.append(
        winTitle,
        h('p', 'results-sub', 'Dernier Kita en vie — les autres ont fini en nuage de pixels.'),
        div('results-winner', glow, div('results-kita-float', kita), caption),
      );
    } else {
      // Le vainqueur a quitté le salon : on ne transforme pas la manche en match nul.
      const leftTitle = h('h2', 'results-title', 'Manche terminée');
      leftTitle.id = 'results-title';
      this.bodyEl.append(
        leftTitle,
        h(
          'p',
          'results-sub',
          'Le vainqueur a quitté le salon avant la fin des réjouissances. Bien joué à lui !',
        ),
        div('results-winner', createBombCanvas('bomb-canvas results-kita')),
      );
    }

    // Bilan de la manche.
    const statsList = div('results-stats');
    const ordered = [...room.members].sort((a, b) => {
      if (a.id === result?.winnerId) return -1;
      if (b.id === result?.winnerId) return 1;
      return a.joinedAt - b.joinedAt;
    });
    for (const member of ordered) {
      const player = game?.players.find((candidate) => candidate.id === member.id);
      const isWinner = member.id === result?.winnerId;
      const color = playerColor(member.color);
      const row = div('results-row');
      row.style.setProperty('--row-color', color.hex);
      if (isWinner) row.classList.add('is-winner');
      if (member.id === selfId) row.classList.add('is-self');
      if (!member.connected) row.classList.add('is-offline');

      const rank = span('results-rank', isWinner ? icon('crown', 18) : icon('bolt', 14));
      const kita = createKitaCanvas(member.color, {
        className: 'kita-canvas kita-canvas--result-row',
      });
      const nameBox = div(
        'results-name-box',
        div(
          'results-name-row',
          span('results-name', member.name),
          member.id === selfId ? span('tag tag--self', 'toi') : null,
        ),
        span(
          'results-detail',
          [
            isWinner ? 'Vainqueur' : player && !player.alive ? 'Éliminé' : drew ? 'Survivant' : '—',
            player
              ? ` · ${player.blocksDestroyed} bloc${player.blocksDestroyed > 1 ? 's' : ''} cassé${player.blocksDestroyed > 1 ? 's' : ''}`
              : '',
          ].join(''),
        ),
      );
      const status = span('results-status', isWinner ? '★' : player && !player.alive ? '×' : '·');
      row.append(rank, kita, nameBox, status);
      statsList.append(row);
    }
    this.bodyEl.append(statsList);

    // Barre d'émotes.
    const emoteBar = div('results-emotes');
    emoteBar.append(span('results-emotes-label', 'Un petit mot ?'));
    for (const emote of EMOTES) {
      const emoteBtn = button(
        'emote-btn',
        [
          createEmoteCanvas(emote.id, 'emote-canvas emote-canvas--btn'),
          span('emote-btn-label', emote.label),
        ],
        () => {
          emoteBtn.classList.add('is-sent');
          window.setTimeout(() => emoteBtn.classList.remove('is-sent'), 400);
          this.cb.onEmote(emote.id);
        },
      );
      emoteBtn.title = emoteLabel(emote.id);
      emoteBar.append(emoteBtn);
    }
    this.bodyEl.append(emoteBar);

    // Actions.
    clear(this.actionsEl);
    const isHost = room.hostId === selfId;
    const connectedCount = room.members.filter((member) => member.connected).length;

    if (isHost) {
      const replayBtn = button(
        'btn btn--primary btn--lg',
        [icon('refresh', 20), span('btn-label', 'Rejouer')],
        () => this.cb.onReplay(),
      );
      replayBtn.disabled = connectedCount < 2;
      replayBtn.dataset.autofocus = 'true';
      const lobbyBtn = button(
        'btn btn--secondary btn--lg',
        [icon('users', 20), span('btn-label', 'Retour au salon')],
        () => this.cb.onToLobby(),
      );
      this.actionsEl.append(
        div('results-host-actions', replayBtn, lobbyBtn),
        h(
          'p',
          'results-helper',
          connectedCount < 2
            ? 'Il faut au moins 2 Kitas connectés pour rejouer. Retourne au salon pour inviter du monde.'
            : `Rejoue avec les ${connectedCount} Kitas connectés, ou reviens au salon pour accueillir d’autres joueurs.`,
        ),
      );
    } else {
      this.actionsEl.append(
        div(
          'waiting-box results-waiting',
          div('waiting-title', [
            icon('crown', 18),
            span('', 'En attente de l’hôte'),
            h('span', 'waiting-dots', span('', '.'), span('', '.'), span('', '.')),
          ]),
          h(
            'p',
            'results-helper',
            selfMember?.connected
              ? 'L’hôte peut relancer une manche ou revenir au salon pour accueillir d’autres Kitas.'
              : 'Tu es hors ligne : la connexion se rétablit…',
          ),
        ),
      );
    }

    const leaveBtn = button(
      'text-link results-leave',
      [icon('leave', 15), span('', 'Quitter le salon')],
      () => this.cb.onLeave(),
    );
    this.actionsEl.append(leaveBtn);
  }

  private pushReaction(memberId: string, emote: EmoteId): void {
    const room = this.room;
    if (!room) return;
    const member = room.members.find((candidate) => candidate.id === memberId);
    if (!member) return;
    this.upsertReaction(member, emote, EMOTE_SHOW_MS);
  }

  private upsertReaction(member: MemberView, emote: EmoteId, ttl: number): void {
    const key = member.id;
    const existing = this.reactionsEl.querySelector<HTMLElement>(`[data-member="${key}"]`);
    const chip = div('reaction-chip');
    chip.dataset.member = key;
    chip.append(
      span('reaction-name', member.id === this.selfId ? 'Toi' : member.name),
      createEmoteCanvas(emote, 'emote-canvas emote-canvas--reaction'),
    );
    const previousTimer = this.reactionTimers.get(key);
    if (previousTimer) window.clearTimeout(previousTimer);
    if (existing) existing.replaceWith(chip);
    else {
      this.reactionsEl.append(chip);
      while (this.reactionsEl.children.length > MAX_PLAYERS + 1) {
        this.reactionsEl.firstElementChild?.remove();
      }
    }
    const timer = window.setTimeout(
      () => {
        this.reactionTimers.delete(key);
        chip.remove();
      },
      Math.max(300, ttl),
    );
    this.reactionTimers.set(key, timer);
  }

  private clearReactionTimers(): void {
    for (const timer of this.reactionTimers.values()) window.clearTimeout(timer);
    this.reactionTimers.clear();
  }
}
