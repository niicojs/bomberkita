import {
  EMOTE_SHOW_MS,
  MAX_PLAYERS,
  PLAYER_COLORS,
  emoteLabel,
  playerColor,
  type MemberView,
  type RoomView,
} from '../../shared/protocol.ts';
import { createBadgeCanvas, createEmoteCanvas, createKitaCanvas } from './artUi.ts';
import { button, clear, copyText, div, h, icon, span, toast } from './dom.ts';

export interface LobbyCallbacks {
  onStart: () => void;
  onSetColor: (color: number) => void;
}

/** Écran d'attente du salon : liste des Kitas, partage du lien, lancement de la manche. */
export class LobbyView {
  readonly element: HTMLDivElement;

  private readonly cb: LobbyCallbacks;
  private readonly shareUrl: string;
  private readonly slotsEl: HTMLDivElement;
  private readonly actionsEl: HTMLDivElement;
  private readonly subtitleEl: HTMLParagraphElement;
  private readonly emoteTimers: number[] = [];

  constructor(code: string, callbacks: LobbyCallbacks) {
    this.cb = callbacks;
    this.shareUrl = `${window.location.origin}/salon/${code}`;
    this.subtitleEl = h('p', 'lobby-sub');
    this.slotsEl = div('lobby-slots');
    this.actionsEl = div('lobby-actions');

    // Partager le lien.
    const linkInput = h('input', 'share-input');
    linkInput.type = 'text';
    linkInput.readOnly = true;
    linkInput.value = this.shareUrl;
    linkInput.setAttribute('aria-label', 'Lien du salon');
    linkInput.addEventListener('focus', () => linkInput.select());

    const copyBtn = button(
      'btn btn--secondary',
      [icon('copy', 18), span('btn-label', 'Copier le lien')],
      async () => {
        const ok = await copyText(this.shareUrl);
        if (ok) {
          toast('Lien copié ! Envoie-le à tes amis.', 'success');
          copyBtn.classList.add('is-done');
          const label = copyBtn.querySelector('.btn-label');
          if (label) label.textContent = 'Copié !';
          window.setTimeout(() => {
            copyBtn.classList.remove('is-done');
            if (label) label.textContent = 'Copier le lien';
          }, 1800);
        } else {
          linkInput.focus();
          linkInput.select();
          toast('Copie impossible : sélectionne le lien puis Ctrl+C.', 'error');
        }
      },
    );

    const shareButtons: HTMLElement[] = [copyBtn];
    if (typeof navigator.share === 'function') {
      const shareBtn = button(
        'btn btn--ghost',
        [icon('share', 18), span('btn-label', 'Partager')],
        async () => {
          try {
            await navigator.share({
              title: 'Kita Boom',
              text: 'Rejoins mon salon Kita Boom et essaie de survivre !',
              url: this.shareUrl,
            });
          } catch {
            // Partage annulé par l'utilisateur.
          }
        },
      );
      shareButtons.push(shareBtn);
    }

    const shareBox = div(
      'share-box',
      div('share-label', icon('link', 15), span('', 'Lien à envoyer')),
      div('share-row', linkInput),
      div('share-buttons', ...shareButtons),
    );

    const sharePanel = div(
      'pixel-panel lobby-main',
      div(
        'lobby-head',
        div(
          'lobby-heading',
          h('p', 'eyebrow', 'Salle d’attente'),
          h('h1', 'lobby-title', 'Salon ', span('code-chip', code)),
          this.subtitleEl,
        ),
        shareBox,
      ),
      this.slotsEl,
      this.actionsEl,
    );

    const rules = div(
      'pixel-panel side-panel',
      h('h2', 'side-title', [icon('info', 18), span('', 'Comment jouer')]),
      h(
        'ul',
        'rules-list',
        h(
          'li',
          'rule-item',
          h('div', 'rule-icon', h('span', 'rule-glyph', '1')),
          div(
            'rule-text',
            h('strong', '', 'Explore et bombe'),
            span('', 'Pose des bombes pour casser les briques et ouvre-toi un chemin.'),
          ),
        ),
        h(
          'li',
          'rule-item',
          h('div', 'rule-icon', h('span', 'rule-glyph', '2')),
          div(
            'rule-text',
            h('strong', '', 'Ramasse les bonus'),
            span('', 'Bombe +, portée + ou vitesse + : ils apparaissent sous les briques.'),
          ),
        ),
        h(
          'li',
          'rule-item',
          h('div', 'rule-icon', h('span', 'rule-glyph', '3')),
          div(
            'rule-text',
            h('strong', '', 'Reste le dernier'),
            span('', 'Attention à tes propres bombes ! Le dernier Kita en vie gagne.'),
          ),
        ),
      ),
      div(
        'bonus-row',
        this.bonusChip('bomb', '+ bombe', 'Plus de bombes simultanées (max 5).'),
        this.bonusChip('range', '+ portée', 'Explosion plus large (max 6).'),
        this.bonusChip('speed', '+ vitesse', 'Déplacements plus rapides (max 3).'),
      ),
    );

    const controls = div(
      'pixel-panel side-panel controls-panel',
      h('h2', 'side-title', [icon('users', 18), span('', 'Les contrôles')]),
      div(
        'control-row',
        h('span', 'control-device', 'Ordinateur'),
        div(
          'keycaps',
          h('kbd', '', '←'),
          h('kbd', '', '↑'),
          h('kbd', '', '↓'),
          h('kbd', '', '→'),
          h('kbd', 'keycap--wide', 'Espace'),
        ),
        h('span', 'control-desc', 'se déplacer · poser une bombe'),
      ),
      div(
        'control-row',
        h('span', 'control-device', 'Téléphone'),
        div('keycaps', h('kbd', '', 'croix'), h('kbd', 'keycap--wide', 'BOMBE')),
        h('span', 'control-desc', 'à gauche pour bouger, à droite pour exploser'),
      ),
    );

    this.element = div('lobby-layout', sharePanel, div('lobby-aside', rules, controls));
  }

  private bonusChip(
    kind: 'bomb' | 'range' | 'speed',
    label: string,
    title: string,
  ): HTMLDivElement {
    const chip = div('bonus-chip');
    chip.title = title;
    chip.append(createBadgeCanvas(kind, 'badge-canvas badge-canvas--sm'), span('', label));
    return chip;
  }

  update(room: RoomView, selfId: string, now: number): void {
    this.clearEmoteTimers();

    const connectedCount = room.members.filter((member) => member.connected).length;
    this.subtitleEl.textContent = `${room.members.length}/${MAX_PLAYERS} Kitas dans le salon · ${connectedCount} en ligne`;

    clear(this.slotsEl);
    const takenColors = new Set(room.members.map((member) => member.color));

    for (let index = 0; index < MAX_PLAYERS; index++) {
      const member = room.members[index];
      if (!member) {
        this.slotsEl.append(this.buildEmptySlot(index));
        continue;
      }
      this.slotsEl.append(this.buildMemberSlot(member, room, selfId, takenColors, now, index));
    }

    clear(this.actionsEl);
    const isHost = room.hostId === selfId;
    if (isHost) {
      const ready = connectedCount >= 2;
      const startBtn = button(
        'btn btn--primary btn--xl btn--block',
        [icon('play', 22), span('btn-label', 'Lancer la manche')],
        () => {
          this.cb.onStart();
        },
      );
      startBtn.disabled = !ready;
      const helper = h(
        'p',
        'lobby-helper',
        ready
          ? 'Tout le monde est prêt ? Lance la manche quand tu veux !'
          : connectedCount <= 1
            ? 'Il faut au moins 2 Kitas connectés pour lancer la manche. Partage le lien !'
            : 'Attends qu’au moins 2 Kitas soient connectés.',
      );
      this.actionsEl.append(startBtn, helper);
    } else {
      const dots = h('span', 'waiting-dots', span('', '.'), span('', '.'), span('', '.'));
      this.actionsEl.append(
        div(
          'waiting-box',
          div('waiting-title', [icon('crown', 18), span('', 'En attente de l’hôte'), dots]),
          h('p', 'lobby-helper', 'La manche démarre dès que l’hôte la lance. Prépare tes pouces !'),
        ),
      );
    }
  }

  destroy(): void {
    this.clearEmoteTimers();
  }

  private clearEmoteTimers(): void {
    for (const timer of this.emoteTimers) window.clearTimeout(timer);
    this.emoteTimers.length = 0;
  }

  private buildEmptySlot(index: number): HTMLDivElement {
    return div(
      'player-slot player-slot--empty',
      div('slot-kita-placeholder', '?'),
      div(
        'slot-info',
        div('slot-name-row', span('slot-name', `Place libre`)),
        span('slot-status', index === 0 ? 'En attente d’un Kita…' : 'En attente d’un Kita…'),
      ),
    );
  }

  private buildMemberSlot(
    member: MemberView,
    room: RoomView,
    selfId: string,
    takenColors: ReadonlySet<number>,
    now: number,
    index: number,
  ): HTMLDivElement {
    const color = playerColor(member.color);
    const isSelf = member.id === selfId;
    const isHost = member.id === room.hostId;
    const slot = div('player-slot');
    slot.style.setProperty('--slot-color', color.hex);
    slot.style.setProperty('--slot-color-dark', color.dark);
    slot.style.setProperty('--slot-color-light', color.light);
    if (isSelf) slot.classList.add('is-self');
    if (!member.connected) slot.classList.add('is-offline');
    if (isHost) slot.classList.add('is-host');

    // Petit numéro de place (couleur du joueur).
    const badge = span('slot-index', String(index + 1));
    badge.style.background = color.hex;
    badge.style.color = '#1b1230';

    const kita = createKitaCanvas(member.color, {
      dir: 2,
      frame: index % 2 === 0 ? 0 : 2,
      className: 'kita-canvas kita-canvas--slot',
    });
    const kitaWrap = div('slot-kita', kita);

    slot.append(badge, kitaWrap);

    // Bulle d'émote.
    if (member.emote && member.emoteAt > 0) {
      const remaining = EMOTE_SHOW_MS - (now - member.emoteAt);
      if (remaining > 0) {
        const bubble = div('slot-emote');
        bubble.append(createEmoteCanvas(member.emote, 'emote-canvas emote-canvas--slot'));
        bubble.setAttribute('aria-label', `Émote : ${emoteLabel(member.emote)}`);
        kitaWrap.append(bubble);
        const timer = window.setTimeout(() => bubble.remove(), remaining);
        this.emoteTimers.push(timer);
      }
    }

    const nameRow = div(
      'slot-name-row',
      span('slot-name', member.name),
      isSelf ? span('tag tag--self', 'toi') : null,
      isHost ? span('tag tag--host', [icon('crown', 13), span('', 'hôte')]) : null,
    );

    const statusRow = div(
      'slot-status',
      span('slot-color-name', color.label),
      span('slot-sep', '·'),
      span(
        `slot-connection${member.connected ? '' : ' is-offline'}`,
        member.connected ? 'en ligne' : 'hors ligne…',
      ),
    );

    const info = div('slot-info', nameRow, statusRow);

    if (isSelf && member.connected) {
      const palette = div('slot-palette');
      palette.setAttribute('role', 'radiogroup');
      palette.setAttribute('aria-label', 'Changer ta couleur');
      PLAYER_COLORS.forEach((swatch, swatchIndex) => {
        const taken = swatchIndex !== member.color && takenColors.has(swatchIndex);
        const swatchBtn = button('mini-swatch');
        swatchBtn.style.setProperty('--swatch', swatch.hex);
        swatchBtn.style.setProperty('--swatch-dark', swatch.dark);
        swatchBtn.classList.toggle('is-selected', swatchIndex === member.color);
        swatchBtn.classList.toggle('is-taken', taken);
        swatchBtn.disabled = taken;
        swatchBtn.title = taken ? `${swatch.label} (déjà prise)` : swatch.label;
        swatchBtn.setAttribute('role', 'radio');
        swatchBtn.setAttribute('aria-checked', String(swatchIndex === member.color));
        swatchBtn.setAttribute(
          'aria-label',
          taken ? `${swatch.label} (déjà prise)` : `Choisir ${swatch.label}`,
        );
        if (swatchIndex === member.color) swatchBtn.append(span('mini-swatch-dot'));
        swatchBtn.addEventListener('click', () => {
          if (swatchIndex === member.color) return;
          this.cb.onSetColor(swatchIndex);
        });
        palette.append(swatchBtn);
      });
      info.append(palette);
    }

    slot.append(info);
    return slot;
  }
}
