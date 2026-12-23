import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  isValidRoomCode,
  normalizeRoomCode,
} from '../../shared/protocol.ts';
import { sound } from '../audio/sound.ts';
import { loadProfile, saveProfile, type Profile } from '../core/storage.ts';
import { createRoom } from '../net/api.ts';
import { createBadgeCanvas, createBombCanvas, createKitaCanvas } from './artUi.ts';
import { button, clear, div, h, icon, span } from './dom.ts';
import { IdentityPicker } from './identity.ts';
import type { Page } from './page.ts';

export interface LandingCallbacks {
  onOpenRoom: (code: string, autoJoin: boolean) => void;
}

type LandingStep = 'home' | 'create' | 'join';

/** Page d'accueil : choix créer/rejoindre, puis formulaire dédié. */
export class LandingPage implements Page {
  private readonly root: HTMLDivElement;
  private readonly callbacks: LandingCallbacks;
  private readonly picker: IdentityPicker;
  private readonly muteBtn: HTMLButtonElement;
  private readonly codeInput: HTMLInputElement;
  private readonly codeError: HTMLParagraphElement;
  private readonly card: HTMLDivElement;
  private readonly choiceScreen: HTMLDivElement;
  private readonly createScreen: HTMLDivElement;
  private readonly joinScreen: HTMLDivElement;

  constructor(container: HTMLElement, callbacks: LandingCallbacks) {
    this.callbacks = callbacks;
    sound.setScene('menu');

    const profile = loadProfile();

    // Barre supérieure.
    this.muteBtn = button('icon-btn icon-btn--labeled');
    this.refreshMuteButton();
    this.muteBtn.addEventListener('click', () => {
      const muted = sound.toggleMuted();
      this.refreshMuteButton();
      if (!muted) sound.sfx('ui');
    });

    const header = h(
      'header',
      'landing-header',
      div('brand', span('brand-kita', 'KITA'), span('brand-boom', 'BOOM')),
      this.muteBtn,
    );

    // Mascottes décoratives.
    const mascots = div('hero-mascots');
    mascots.setAttribute('aria-hidden', 'true');
    const specs: Array<{ color: number; dir: 1 | 2 | 3; delay: string }> = [
      { color: 4, dir: 3, delay: '0s' },
      { color: 0, dir: 2, delay: '.16s' },
      { color: 2, dir: 2, delay: '.32s' },
      { color: 3, dir: 1, delay: '.48s' },
    ];
    for (const spec of specs) {
      const wrap = div('hero-mascot');
      wrap.style.setProperty('--delay', spec.delay);
      wrap.append(
        createKitaCanvas(spec.color, { dir: spec.dir, className: 'kita-canvas hero-kita' }),
      );
      mascots.append(wrap);
    }
    const bomb = createBombCanvas('bomb-canvas hero-bomb');
    mascots.append(bomb);

    const hero = h(
      'section',
      'hero',
      h('p', 'eyebrow hero-eyebrow', [
        icon('bolt', 15),
        span('', 'Bomberman multijoueur · 2 à 4 Kitas'),
      ]),
      h('h1', 'hero-title', span('hero-title-kita', 'Kita'), span('hero-title-boom', 'Boom')),
      h(
        'p',
        'hero-lead',
        'Mi-girafe, mi-cochon, ',
        h('strong', '', '100 % explosif'),
        '. Crée ou rejoins un salon, invite tes amis et reste le dernier Kita en vie.',
      ),
      mascots,
      h(
        'ul',
        'hero-facts',
        h('li', 'fact-chip', [icon('users', 16), span('', '2 à 4 joueurs')]),
        h('li', 'fact-chip', [icon('smile', 16), span('', 'PC & téléphone')]),
        h('li', 'fact-chip', [icon('trophy', 16), span('', 'Une manche, un survivant')]),
      ),
    );

    // Formulaire de création.
    this.picker = new IdentityPicker({
      idPrefix: 'home',
      initialName: profile.name,
      initialColor: profile.color,
      submitLabel: 'Créer le salon',
      submitIcon: 'play',
      hint: 'Aucun compte : ton pseudo et ta couleur restent dans ton navigateur.',
      onSubmit: (submitted) => void this.handleCreate(submitted),
    });

    // Rejoindre par code.
    this.codeInput = h('input', 'text-input code-input');
    this.codeInput.id = 'join-code-input';
    this.codeInput.type = 'text';
    this.codeInput.maxLength = ROOM_CODE_LENGTH;
    this.codeInput.placeholder = 'ABCD';
    this.codeInput.autocomplete = 'off';
    this.codeInput.autocapitalize = 'characters';
    this.codeInput.spellcheck = false;
    this.codeInput.setAttribute('aria-describedby', 'join-code-error');
    this.codeError = h('p', 'field-error');
    this.codeError.id = 'join-code-error';
    this.codeError.setAttribute('role', 'alert');

    this.codeInput.addEventListener('input', () => {
      const cleaned = normalizeRoomCode(this.codeInput.value)
        .split('')
        .filter((char) => ROOM_CODE_ALPHABET.includes(char))
        .join('')
        .slice(0, ROOM_CODE_LENGTH);
      if (this.codeInput.value !== cleaned) this.codeInput.value = cleaned;
      this.clearCodeError();
    });

    const joinLabel = h('label', 'field-label', 'Code du salon');
    joinLabel.htmlFor = this.codeInput.id;
    const joinBtn = button('btn btn--secondary btn--lg btn--block', [
      icon('link', 19),
      span('btn-label', 'Rejoindre la partie'),
    ]);
    joinBtn.type = 'submit';
    const joinForm = h(
      'form',
      'join-inline',
      joinLabel,
      div('join-inline-row', this.codeInput, joinBtn),
      this.codeError,
    );
    joinForm.noValidate = true;
    joinForm.addEventListener('submit', (event) => {
      event.preventDefault();
      this.handleJoinByCode();
    });

    // Écran 1 : choix explicite entre créer et rejoindre.
    this.choiceScreen = div(
      'landing-choice',
      h('p', 'eyebrow landing-choice-eyebrow', [
        icon('door', 15),
        span('', 'Prêt à exploser ?'),
      ]),
      h('h2', 'landing-choice-title', 'Que veux-tu faire ?'),
      button(
        'choice-btn choice-btn--create',
        [
          span('choice-icon', icon('plus', 24)),
          span(
            'choice-text',
            span('choice-title', 'Créer une partie'),
            span('choice-desc', 'Lance un salon et invite tes amis avec un lien.'),
          ),
        ],
        () => this.showStep('create'),
      ),
      button(
        'choice-btn choice-btn--join',
        [
          span('choice-icon', icon('link', 24)),
          span(
            'choice-text',
            span('choice-title', 'Rejoindre une partie'),
            span('choice-desc', 'Entre le code à 4 caractères partagé par un ami.'),
          ),
        ],
        () => this.showStep('join'),
      ),
    );

    // Écran 2 (créer) : identité puis création du salon.
    this.createScreen = div(
      'landing-step',
      this.stepHead('Créer une partie', 'Choisis ton pseudo et ta couleur, puis lance le salon.'),
      this.picker.element,
    );

    // Écran 2 (rejoindre) : code du salon.
    this.joinScreen = div(
      'landing-step',
      this.stepHead('Rejoindre une partie', 'Entre le code à 4 caractères partagé par un ami.'),
      joinForm,
    );

    this.card = div('pixel-panel landing-card');
    const main = h('main', 'landing-main', hero, this.card);

    // Section « comment ça marche ».
    const howCard = (
      number: string,
      title: string,
      text: string,
      art: HTMLElement,
    ): HTMLDivElement =>
      div(
        'how-card pixel-panel',
        div('how-number', number),
        div('how-art', art),
        h('h3', 'how-title', title),
        h('p', 'how-text', text),
      );

    const miniKitas = div(
      'how-kita-row',
      createKitaCanvas(1, { className: 'kita-canvas how-kita' }),
      createKitaCanvas(4, { className: 'kita-canvas how-kita' }),
      createKitaCanvas(2, { className: 'kita-canvas how-kita' }),
    );
    const linkArt = div('how-icon-bubble', icon('link', 34));
    const bonusArt = div(
      'how-bonus-row',
      createBadgeCanvas('bomb', 'badge-canvas badge-canvas--md'),
      createBadgeCanvas('range', 'badge-canvas badge-canvas--md'),
      createBadgeCanvas('speed', 'badge-canvas badge-canvas--md'),
    );

    const how = h(
      'section',
      'landing-how',
      h('h2', 'section-title', 'Comment ça marche ?'),
      div(
        'how-grid',
        howCard(
          '01',
          'Crée ton Kita',
          'Choisis un pseudo et une couleur, puis lance ton salon en un clic. Pas de compte, pas de chichi.',
          miniKitas,
        ),
        howCard(
          '02',
          'Partage le lien',
          'Envoie le lien du salon à tes amis. Jusqu’à 4 Kitas te rejoignent, sur ordinateur comme sur téléphone.',
          linkArt,
        ),
        howCard(
          '03',
          'Allume tout !',
          'Bombes, briques, bonus et réactions en chaîne : une seule manche, un seul survivant. Attention à tes propres bombes !',
          bonusArt,
        ),
      ),
    );

    const footer = h(
      'footer',
      'landing-footer',
      'Kita Boom — mi-girafe, mi-cochon, tout pixels et tout feu.',
    );

    this.root = div(
      'landing',
      div(
        'landing-bg',
        span('bg-pixel bg-pixel--1'),
        span('bg-pixel bg-pixel--2'),
        span('bg-pixel bg-pixel--3'),
        span('bg-pixel bg-pixel--4'),
        span('bg-pixel bg-pixel--5'),
        span('bg-grid'),
      ),
      header,
      main,
      how,
      footer,
    );
    container.append(this.root);
    this.showStep('home');
  }

  destroy(): void {
    this.root.remove();
  }

  private stepHead(title: string, subtitle: string): HTMLDivElement {
    const back = button(
      'btn btn--ghost btn--sm step-back',
      [icon('arrowLeft', 15), span('btn-label', 'Retour')],
      () => this.showStep('home'),
    );
    return div(
      'step-head',
      back,
      h('h2', 'step-title', title),
      h('p', 'step-subtitle', subtitle),
    );
  }

  private showStep(step: LandingStep): void {
    clear(this.card);
    if (step === 'home') {
      this.card.append(this.choiceScreen);
    } else if (step === 'create') {
      this.picker.clearError();
      this.card.append(this.createScreen);
    } else {
      this.clearCodeError();
      this.card.append(this.joinScreen);
    }
    this.card.dataset.step = step;
  }

  private refreshMuteButton(): void {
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

  private async handleCreate(profile: Profile): Promise<void> {
    saveProfile(profile);
    sound.sfx('ui');
    this.picker.setBusy(true, 'Création du salon…');
    try {
      const code = await createRoom();
      sound.sfx('join');
      this.callbacks.onOpenRoom(code, true);
    } catch (error) {
      this.picker.setBusy(false);
      const message =
        error instanceof Error ? error.message : 'Impossible de créer le salon pour le moment.';
      this.picker.showError(message);
      sound.sfx('error');
    }
  }

  private handleJoinByCode(): void {
    const code = normalizeRoomCode(this.codeInput.value);
    if (!isValidRoomCode(code)) {
      this.codeError.textContent = 'Un code de salon fait 4 caractères (lettres et chiffres).';
      this.codeInput.setAttribute('aria-invalid', 'true');
      this.codeInput.classList.add('is-invalid');
      this.codeInput.focus();
      sound.sfx('error');
      return;
    }
    this.clearCodeError();
    sound.sfx('ui');
    this.callbacks.onOpenRoom(code, false);
  }

  private clearCodeError(): void {
    this.codeError.textContent = '';
    this.codeInput.removeAttribute('aria-invalid');
    this.codeInput.classList.remove('is-invalid');
  }
}
