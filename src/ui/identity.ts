import {
  NAME_MAX,
  NAME_MIN,
  PLAYER_COLORS,
  cleanName,
  isValidName,
  playerColor,
  type PlayerColor,
} from '../../shared/protocol.ts';
import { createKitaCanvas, paintKitaCanvas } from './artUi.ts';
import { button, clear, div, h, icon, span, type IconName } from './dom.ts';

export interface IdentityPickerOptions {
  idPrefix: string;
  initialName: string;
  initialColor: number;
  takenColors?: readonly number[];
  submitLabel: string;
  submitIcon?: IconName;
  hint?: string;
  onSubmit: (profile: { name: string; color: number }) => void;
}

let pickerSequence = 0;

/** Formulaire réutilisable : pseudo + couleur + aperçu animé du Kita. */
export class IdentityPicker {
  readonly element: HTMLFormElement;
  readonly nameInput: HTMLInputElement;
  readonly errorEl: HTMLParagraphElement;

  private readonly stageCanvas: HTMLCanvasElement;
  private readonly stageName: HTMLSpanElement;
  private readonly stageTag: HTMLSpanElement;
  private readonly colorGrid: HTMLDivElement;
  private readonly counter: HTMLSpanElement;
  private readonly hintEl: HTMLParagraphElement;
  private readonly submitBtn: HTMLButtonElement;
  private readonly submitLabel: HTMLSpanElement;
  private readonly frameTimer: number;

  private readonly options: IdentityPickerOptions;
  private color: number;
  private taken = new Set<number>();
  private busy = false;
  private busyLabel = '';
  private frame = 0;
  private animating = false;

  constructor(options: IdentityPickerOptions) {
    this.options = options;
    const uid = `${options.idPrefix}-${++pickerSequence}`;
    this.color = options.initialColor;
    this.taken = new Set(options.takenColors ?? []);

    this.stageCanvas = createKitaCanvas(this.color, {
      className: 'kita-canvas identity-mascot',
    });
    this.stageName = span('identity-stage-name', options.initialName || 'Ton Kita');
    this.stageTag = span('identity-stage-tag', '');
    const stage = div(
      'identity-stage',
      div('identity-stage-glow'),
      div(
        'identity-stage-sparkles',
        span('spark spark--1'),
        span('spark spark--2'),
        span('spark spark--3'),
      ),
      this.stageCanvas,
      div('identity-stage-caption', this.stageName, this.stageTag),
    );

    this.nameInput = h('input', 'text-input');
    this.nameInput.id = `${uid}-name`;
    this.nameInput.type = 'text';
    this.nameInput.maxLength = NAME_MAX;
    this.nameInput.setAttribute('autocomplete', 'nickname');
    this.nameInput.placeholder = 'Ex. : KitaFou';
    this.nameInput.spellcheck = false;
    this.nameInput.value = options.initialName;
    this.nameInput.setAttribute('aria-describedby', `${uid}-help ${uid}-error`);

    this.errorEl = h('p', 'field-error');
    this.errorEl.id = `${uid}-error`;
    this.errorEl.setAttribute('role', 'alert');

    this.counter = span('field-count', '0/12');
    const label = h('label', 'field-label', 'Ton pseudo');
    label.htmlFor = this.nameInput.id;

    const nameRow = div('field-row', this.nameInput, this.counter);
    const nameGroup = div('field-group', label, nameRow, div('field-meta', this.errorEl));

    this.colorGrid = div('color-grid');
    this.colorGrid.setAttribute('role', 'radiogroup');
    this.colorGrid.setAttribute('aria-label', 'Couleur de ton Kita');
    const colorLabel = span('field-label', 'Ta couleur');

    this.hintEl = h('p', 'identity-hint');
    this.hintEl.id = `${uid}-help`;
    this.hintEl.textContent =
      options.hint ?? 'Ton pseudo et ta couleur sont mémorisés sur cet appareil.';

    this.submitLabel = span('btn-label', options.submitLabel);
    this.submitBtn = button('btn btn--primary btn--lg btn--block', [
      options.submitIcon ? icon(options.submitIcon, 20) : null,
      this.submitLabel,
    ]);
    this.submitBtn.type = 'submit';

    this.element = h(
      'form',
      'identity-picker',
      stage,
      div(
        'identity-fields',
        nameGroup,
        div('field-group', colorLabel, this.colorGrid),
        this.hintEl,
        this.submitBtn,
      ),
    );
    this.element.noValidate = true;

    this.element.addEventListener('submit', (event) => {
      event.preventDefault();
      this.submit();
    });
    this.nameInput.addEventListener('input', () => {
      this.clearError();
      this.refreshPreviewText();
    });
    this.nameInput.addEventListener('blur', () => {
      const cleaned = cleanName(this.nameInput.value);
      if (cleaned !== this.nameInput.value) this.nameInput.value = cleaned;
      this.refreshPreviewText();
    });

    this.renderColors();
    this.refreshPreviewText();

    // Petite animation d'inclinaison : le Kita alterne quelques frames.
    this.frameTimer = window.setInterval(() => {
      if (!this.element.isConnected) {
        window.clearInterval(this.frameTimer);
        return;
      }
      if (this.animating || this.busy) return;
      this.frame = (this.frame + 1) % 4;
      paintKitaCanvas(this.stageCanvas, this.color, 2, this.frame);
    }, 230);
  }

  getColor(): number {
    return this.color;
  }

  getName(): string {
    return cleanName(this.nameInput.value);
  }

  setTakenColors(taken: readonly number[], keepColor?: number): void {
    this.taken = new Set(taken);
    if (keepColor !== undefined) this.color = keepColor;
    if (this.taken.has(this.color)) {
      const free = PLAYER_COLORS.findIndex((_, index) => !this.taken.has(index));
      if (free >= 0) this.color = free;
    }
    this.renderColors();
    this.refreshPreviewText();
  }

  setBusy(busy: boolean, label?: string): void {
    this.busy = busy;
    this.busyLabel = busy ? (label ?? 'Connexion…') : '';
    this.submitBtn.disabled = busy;
    this.nameInput.disabled = busy;
    this.colorGrid.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
      btn.disabled = busy || this.taken.has(Number(btn.dataset.color));
    });
    this.element.classList.toggle('is-busy', busy);
    this.stageTag.textContent = busy ? this.busyLabel : playerColor(this.color).label;
    this.stageTag.classList.toggle('is-visible', busy);
    this.animating = busy;
    if (!busy) paintKitaCanvas(this.stageCanvas, this.color, 2, 0);
  }

  focus(): void {
    this.nameInput.focus({ preventScroll: true });
  }

  showError(message: string): void {
    this.errorEl.textContent = message;
    this.nameInput.setAttribute('aria-invalid', 'true');
    this.nameInput.classList.add('is-invalid');
  }

  clearError(): void {
    this.errorEl.textContent = '';
    this.nameInput.removeAttribute('aria-invalid');
    this.nameInput.classList.remove('is-invalid');
  }

  private refreshPreviewText(): void {
    const raw = cleanName(this.nameInput.value);
    const count = raw.length;
    this.counter.textContent = `${Math.min(count, 99)}/${NAME_MAX}`;
    this.counter.classList.toggle('is-over', count > NAME_MAX);
    this.stageName.textContent = raw.length > 0 ? raw : 'Ton Kita';
    const color: PlayerColor = playerColor(this.color);
    this.stageTag.style.setProperty('--tag-color', color.hex);
    if (!this.busy) this.stageTag.textContent = color.label;
  }

  private renderColors(): void {
    clear(this.colorGrid);
    PLAYER_COLORS.forEach((color, index) => {
      const isTaken = this.taken.has(index);
      const isSelected = this.color === index;
      const btn = button('color-swatch');
      btn.dataset.color = String(index);
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(isSelected));
      btn.setAttribute('aria-label', `${color.label}${isTaken ? ' (déjà prise)' : ''}`);
      btn.style.setProperty('--swatch', color.hex);
      btn.style.setProperty('--swatch-dark', color.dark);
      btn.classList.toggle('is-selected', isSelected);
      btn.classList.toggle('is-taken', isTaken);
      btn.disabled = isTaken || this.busy;
      btn.title = isTaken ? 'Couleur déjà prise' : color.label;

      btn.append(
        createKitaCanvas(index, { className: 'kita-canvas kita-canvas--swatch' }),
        span('color-swatch-name', isTaken ? 'Prise' : color.label),
      );
      if (isSelected) btn.append(span('color-swatch-check', icon('check', 14)));

      btn.addEventListener('click', () => {
        if (this.busy || this.taken.has(index)) return;
        this.color = index;
        this.frame = 0;
        paintKitaCanvas(this.stageCanvas, this.color, 2, 0);
        this.refreshPreviewText();
        this.renderColors();
        const selected = this.colorGrid.querySelector<HTMLButtonElement>(
          `button[data-color="${index}"]`,
        );
        selected?.focus({ preventScroll: true });
      });
      this.colorGrid.append(btn);
    });
  }

  private submit(): void {
    if (this.busy) return;
    this.clearError();
    const name = this.getName();
    if (name.length < NAME_MIN) {
      this.showError(`Choisis un pseudo d’au moins ${NAME_MIN} caractères.`);
      this.nameInput.focus();
      return;
    }
    if (name.length > NAME_MAX) {
      this.showError(`Ton pseudo doit faire ${NAME_MAX} caractères maximum.`);
      this.nameInput.focus();
      return;
    }
    if (!isValidName(name)) {
      this.showError('Lettres, chiffres, espaces, apostrophes, tirets et _ uniquement.');
      this.nameInput.focus();
      return;
    }
    if (this.taken.has(this.color)) {
      this.showError('Cette couleur est déjà prise, choisis-en une autre.');
      return;
    }
    this.options.onSubmit({ name, color: this.color });
  }
}
