import {
  CANVAS_H,
  CANVAS_W,
  playerColor,
  type Dir,
  type GameEvent,
  type InputDir,
  type RoomView,
} from '../../shared/protocol.ts';
import { sound } from '../audio/sound.ts';
import { GameRenderer } from '../game/renderer.ts';
import { createBadgeCanvas, createBombCanvas } from './artUi.ts';
import { button, clear, div, h, icon, span } from './dom.ts';

export interface GameViewCallbacks {
  onInput: (dir: InputDir) => void;
  onBomb: () => void;
}

const KEY_DIRS: Readonly<Record<string, Dir>> = {
  ArrowUp: 0,
  KeyW: 0,
  ArrowRight: 1,
  KeyD: 1,
  ArrowDown: 2,
  KeyS: 2,
  ArrowLeft: 3,
  KeyA: 3,
};

const DPAD_BUTTONS: ReadonlyArray<{ dir: Dir; cls: string; label: string }> = [
  { dir: 0, cls: 'dpad-btn--up', label: 'Haut' },
  { dir: 3, cls: 'dpad-btn--left', label: 'Gauche' },
  { dir: 1, cls: 'dpad-btn--right', label: 'Droite' },
  { dir: 2, cls: 'dpad-btn--down', label: 'Bas' },
];

/** Vue de jeu : HUD, arène canvas, compte à rebours, contrôles clavier et tactiles. */
export class GameView {
  readonly element: HTMLDivElement;

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: GameRenderer;
  private readonly clock: () => number;
  private readonly selfId: string;
  private readonly cb: GameViewCallbacks;

  private readonly hudEl: HTMLDivElement;
  private readonly arenaZone: HTMLDivElement;
  private readonly arenaFrame: HTMLDivElement;
  private readonly countdownEl: HTMLDivElement;
  private readonly countdownMain: HTMLSpanElement;
  private readonly countdownSub: HTMLSpanElement;
  private readonly deadBanner: HTMLDivElement;
  private readonly dpadEl: HTMLDivElement;
  private readonly bombBtn: HTMLButtonElement;
  private readonly touchControls: HTMLDivElement;
  private readonly dpadBtns = new Map<Dir, HTMLButtonElement>();

  private room: RoomView | null = null;
  private heldDirs: Dir[] = [];
  private dpadDir: InputDir = -1;
  private dpadPointerId: number | null = null;
  private currentDir: InputDir = -1;

  private raf = 0;
  private destroyed = false;
  private resizeObserver: ResizeObserver | null = null;
  private countdownKey = '';
  private hudSignature = '';
  private fitQueued = false;

  constructor(code: string, selfId: string, clock: () => number, callbacks: GameViewCallbacks) {
    this.clock = clock;
    this.selfId = selfId;
    this.cb = callbacks;

    this.hudEl = div('hud');
    this.hudEl.setAttribute('aria-label', 'Joueurs et statistiques');

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'arena-canvas';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', `Arène de Kita Boom — salon ${code}`);

    this.countdownMain = span('countdown-main');
    this.countdownSub = span('countdown-sub');
    this.countdownEl = div(
      'countdown',
      div('countdown-burst', this.countdownMain, this.countdownSub),
    );
    this.countdownEl.setAttribute('aria-live', 'assertive');

    this.deadBanner = div('dead-banner', [
      icon('bolt', 16),
      span('', 'Tu es éliminé·e — profite du spectacle !'),
    ]);

    this.arenaFrame = div('arena-frame', this.canvas, this.deadBanner, this.countdownEl);
    this.arenaZone = div('arena-zone', this.arenaFrame);

    // Croix directionnelle tactile.
    this.dpadEl = div('dpad');
    this.dpadEl.setAttribute('role', 'group');
    this.dpadEl.setAttribute('aria-label', 'Croix directionnelle tactile');
    const center = div('dpad-center');
    this.dpadEl.append(center);
    for (const { dir, cls, label } of DPAD_BUTTONS) {
      const btn = button(`dpad-btn ${cls}`);
      btn.tabIndex = -1;
      btn.setAttribute('aria-label', label);
      btn.append(span('dpad-arrow'));
      this.dpadBtns.set(dir, btn);
      this.dpadEl.append(btn);
    }

    // Bouton bombe.
    this.bombBtn = button('bomb-btn');
    this.bombBtn.tabIndex = -1;
    this.bombBtn.setAttribute('aria-label', 'Poser une bombe');
    this.bombBtn.append(
      createBombCanvas('bomb-canvas bomb-btn-icon'),
      span('bomb-btn-label', 'BOMBE'),
    );

    this.touchControls = div('touch-controls', this.dpadEl, this.bombBtn);

    const keyboardHint = div(
      'desktop-hint',
      div(
        'hint-group',
        span('hint-label', 'Se déplacer'),
        div('keycaps', h('kbd', '', '←'), h('kbd', '', '↑'), h('kbd', '', '↓'), h('kbd', '', '→')),
        span('hint-or', 'ou'),
        div('keycaps', h('kbd', '', 'Z'), h('kbd', '', 'Q'), h('kbd', '', 'S'), h('kbd', '', 'D')),
      ),
      div(
        'hint-group',
        span('hint-label', 'Poser une bombe'),
        div(
          'keycaps',
          h('kbd', 'keycap--wide', 'Espace'),
          span('hint-or', 'ou'),
          h('kbd', '', 'E'),
        ),
      ),
    );

    this.element = div('game-view', this.hudEl, this.arenaZone, keyboardHint, this.touchControls);

    this.renderer = new GameRenderer(this.canvas, selfId, clock);
    this.renderer.start();

    window.addEventListener('keydown', this.onKeyDown, { capture: true });
    window.addEventListener('keyup', this.onKeyUp, { capture: true });
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.dpadEl.addEventListener('pointerdown', this.onDpadPointer);
    this.dpadEl.addEventListener('pointermove', this.onDpadPointer);
    this.dpadEl.addEventListener('pointerup', this.onDpadPointer);
    this.dpadEl.addEventListener('pointercancel', this.onDpadPointer);
    this.dpadEl.addEventListener('lostpointercapture', this.onDpadPointer);
    this.dpadEl.addEventListener('contextmenu', (event) => event.preventDefault());

    this.bombBtn.addEventListener('pointerdown', this.onBombPointerDown);
    this.bombBtn.addEventListener('pointerup', this.onBombPointerUp);
    this.bombBtn.addEventListener('pointercancel', this.onBombPointerUp);
    this.bombBtn.addEventListener('pointerleave', this.onBombPointerUp);
    this.bombBtn.addEventListener('contextmenu', (event) => event.preventDefault());

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.queueFit());
      this.resizeObserver.observe(this.arenaZone);
    }
    window.addEventListener('resize', this.queueFit);

    this.raf = requestAnimationFrame(this.loop);
    this.queueFit();
  }

  /** Premier affichage ou reconnexion : on recale le renderer sans effets. */
  reset(room: RoomView): void {
    this.room = room;
    this.renderer.reset(room);
    this.hudSignature = '';
    this.updateHud(room);
    this.applyDerivedState(room);
    this.updateCountdown(true);
  }

  update(room: RoomView, events: readonly GameEvent[]): void {
    const previousStartedAt = this.room?.game?.startedAt ?? 0;
    this.room = room;
    this.renderer.applyState(room, events);
    const newRound = room.phase === 'playing' && room.game?.startedAt !== previousStartedAt;
    if (newRound) {
      this.countdownKey = '';
      this.clearInputs(false);
    }
    this.updateHud(room);
    this.applyDerivedState(room);
    this.updateCountdown(false);
    this.queueFit();
  }

  /** Renvoie la direction actuellement maintenue (après une reconnexion). */
  resendInput(): void {
    if (this.currentDir !== -1 && this.canControl()) this.cb.onInput(this.currentDir);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.renderer.stop();
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.queueFit);
    window.removeEventListener('keydown', this.onKeyDown, { capture: true });
    window.removeEventListener('keyup', this.onKeyUp, { capture: true });
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.clearInputs(false);
  }

  /* ------------------------------------------------------------------ */
  /*                        État dérivé & HUD                            */
  /* ------------------------------------------------------------------ */

  private applyDerivedState(room: RoomView): void {
    const self = room.game?.players.find((player) => player.id === this.selfId);
    const playing = room.phase === 'playing';
    const selfAlive = Boolean(self?.alive);
    const canPlay = playing && selfAlive;

    this.element.classList.toggle('is-dead', playing && !selfAlive);
    this.deadBanner.classList.toggle('is-visible', playing && Boolean(self) && !selfAlive);
    this.touchControls.classList.toggle('is-disabled', !canPlay);

    if (!canPlay && this.currentDir !== -1) {
      this.clearInputs(true);
    }
    if (!canPlay) {
      this.dpadPointerId = null;
      this.dpadDir = -1;
      this.updateDpadHighlight();
    }
  }

  private canControl(): boolean {
    const room = this.room;
    if (!room || room.phase !== 'playing' || !room.game) return false;
    const self = room.game.players.find((player) => player.id === this.selfId);
    return Boolean(self?.alive);
  }

  private canBomb(): boolean {
    const room = this.room;
    if (!room || room.phase !== 'playing' || !room.game) return false;
    const self = room.game.players.find((player) => player.id === this.selfId);
    if (!self?.alive) return false;
    return this.clock() >= room.game.countdownEndsAt;
  }

  private updateHud(room: RoomView): void {
    const game = room.game;
    if (!game) return;
    const signature = room.members
      .map((member) => {
        const player = game.players.find((candidate) => candidate.id === member.id);
        return [
          member.id,
          member.name,
          member.color,
          member.connected ? 1 : 0,
          player ? [player.alive ? 1 : 0, player.bombs, player.range, player.speed].join('.') : '-',
          room.hostId === member.id ? 1 : 0,
        ].join(':');
      })
      .join('|');
    if (signature === this.hudSignature) return;
    this.hudSignature = signature;

    clear(this.hudEl);
    for (const member of room.members) {
      const player = game.players.find((candidate) => candidate.id === member.id);
      const color = playerColor(member.color);
      const chip = div('hud-chip');
      chip.style.setProperty('--chip', color.hex);
      chip.style.setProperty('--chip-dark', color.dark);
      if (member.id === this.selfId) chip.classList.add('is-self');
      if (player && !player.alive) chip.classList.add('is-dead');
      if (!member.connected) chip.classList.add('is-offline');

      const nameRow = div(
        'hud-name-row',
        span('hud-dot'),
        span('hud-name', member.name),
        member.id === this.selfId ? span('tag tag--self', 'toi') : null,
        room.hostId === member.id ? span('hud-host', icon('crown', 12)) : null,
      );

      const stats = div('hud-stats');
      if (player && player.alive) {
        stats.append(
          this.hudStat('bomb', player.bombs, `Bombes simultanées : ${player.bombs}`),
          this.hudStat('range', player.range, `Portée d’explosion : ${player.range}`),
          this.hudStat('speed', player.speed, `Bonus vitesse : ${player.speed}/3`),
        );
      } else {
        stats.append(span('hud-eliminated', member.connected ? 'Éliminé' : 'Éliminé · hors ligne'));
      }

      chip.append(nameRow, stats);
      chip.title = `${member.name}${member.connected ? '' : ' (déconnecté)'}`;
      this.hudEl.append(chip);
    }
  }

  private hudStat(kind: 'bomb' | 'range' | 'speed', value: number, title: string): HTMLSpanElement {
    const item = span('hud-stat');
    item.title = title;
    item.append(
      createBadgeCanvas(kind, 'badge-canvas badge-canvas--hud'),
      span('hud-stat-value', String(value)),
    );
    return item;
  }

  /* ------------------------------------------------------------------ */
  /*                          Clavier & tactile                          */
  /* ------------------------------------------------------------------ */

  private isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.destroyed || this.isTypingTarget(event.target)) return;
    const dir = KEY_DIRS[event.code];
    if (dir !== undefined) {
      if (!this.canControl()) return;
      event.preventDefault();
      if (!this.heldDirs.includes(dir)) this.heldDirs.push(dir);
      this.recomputeDir();
      return;
    }
    if (event.code === 'Space' || event.code === 'KeyE') {
      if (!this.canControl()) return;
      event.preventDefault();
      if (event.repeat) return;
      if (this.canBomb()) this.cb.onBomb();
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (this.destroyed || this.isTypingTarget(event.target)) return;
    const dir = KEY_DIRS[event.code];
    if (dir === undefined) return;
    if (this.heldDirs.includes(dir)) {
      event.preventDefault();
      this.heldDirs = this.heldDirs.filter((candidate) => candidate !== dir);
      this.recomputeDir();
    }
  };

  private readonly onWindowBlur = (): void => {
    this.clearInputs(true);
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) this.clearInputs(true);
  };

  private recomputeDir(): void {
    const dir: InputDir =
      this.dpadDir !== -1
        ? this.dpadDir
        : this.heldDirs.length > 0
          ? this.heldDirs[this.heldDirs.length - 1]!
          : -1;
    if (dir === this.currentDir) return;
    this.currentDir = dir;
    if (dir !== -1 && !this.canControl()) return;
    this.cb.onInput(dir);
  }

  private clearInputs(sendRelease: boolean): void {
    this.heldDirs = [];
    this.dpadDir = -1;
    this.dpadPointerId = null;
    this.updateDpadHighlight();
    if (this.currentDir !== -1) {
      this.currentDir = -1;
      if (sendRelease) this.cb.onInput(-1);
    }
  }

  private updateDpadHighlight(): void {
    for (const [dir, btn] of this.dpadBtns) {
      btn.classList.toggle('is-active', this.dpadDir === dir);
    }
  }

  private readonly onDpadPointer = (event: PointerEvent): void => {
    if (this.destroyed) return;
    event.preventDefault();

    if (event.type === 'pointerdown') {
      if (!this.canControl() || this.dpadPointerId !== null) return;
      this.dpadPointerId = event.pointerId;
      try {
        this.dpadEl.setPointerCapture(event.pointerId);
      } catch {
        // Certains navigateurs n'acceptent pas la capture : le glissement fonctionne quand même.
      }
    }

    if (event.pointerId !== this.dpadPointerId) return;

    if (
      event.type === 'pointerup' ||
      event.type === 'pointercancel' ||
      event.type === 'lostpointercapture'
    ) {
      this.dpadPointerId = null;
      this.dpadDir = -1;
      this.updateDpadHighlight();
      this.recomputeDir();
      return;
    }

    if (event.type !== 'pointermove' && event.type !== 'pointerdown') return;
    const rect = this.dpadEl.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const deadZone = Math.max(8, rect.width * 0.1);
    let nextDir: InputDir = -1;
    if (Math.hypot(dx, dy) >= deadZone) {
      nextDir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
    }
    this.dpadDir = nextDir;
    this.updateDpadHighlight();
    this.recomputeDir();
  };

  private readonly onBombPointerDown = (event: PointerEvent): void => {
    if (this.destroyed) return;
    event.preventDefault();
    if (!this.canControl()) return;
    this.bombBtn.classList.add('is-pressed');
    try {
      this.bombBtn.setPointerCapture(event.pointerId);
    } catch {
      // Rien à faire.
    }
    if (this.canBomb()) this.cb.onBomb();
  };

  private readonly onBombPointerUp = (): void => {
    this.bombBtn.classList.remove('is-pressed');
  };

  /* ------------------------------------------------------------------ */
  /*                        Compte à rebours & taille                    */
  /* ------------------------------------------------------------------ */

  private readonly loop = (): void => {
    if (this.destroyed) return;
    this.updateCountdown(false);
    this.raf = requestAnimationFrame(this.loop);
  };

  private updateCountdown(force: boolean): void {
    const room = this.room;
    const game = room?.game;
    let key = '';
    let text = '';
    let sub = '';
    let variant: 'count' | 'go' = 'count';

    if (room && game && room.phase === 'playing') {
      const now = this.clock();
      const remaining = game.countdownEndsAt - now;
      if (remaining > 3000) {
        key = 'ready';
        text = 'Prêt ?';
        sub = 'Dernier Kita en vie';
      } else if (remaining > 0) {
        const number = Math.min(3, Math.max(1, Math.ceil(remaining / 1000)));
        key = `n${number}`;
        text = String(number);
        sub = 'Prépare tes bombes';
      } else if (now < game.countdownEndsAt + 850) {
        key = 'go';
        text = 'GO !';
        sub = '';
        variant = 'go';
      }
    }

    if (force) this.countdownKey = '';
    if (!text) {
      this.countdownEl.classList.remove('is-visible', 'is-go');
      this.countdownKey = '';
      return;
    }
    if (key === this.countdownKey) {
      this.countdownEl.classList.add('is-visible');
      return;
    }
    this.countdownKey = key;

    this.countdownMain.textContent = text;
    this.countdownSub.textContent = sub;
    this.countdownEl.classList.remove('is-go');
    if (variant === 'go') this.countdownEl.classList.add('is-go');
    this.countdownEl.classList.remove('is-visible');
    // Force le redémarrage de l'animation CSS.
    this.countdownEl.getBoundingClientRect();
    this.countdownEl.classList.add('is-visible');

    this.countdownMain.classList.remove('countdown-pop');
    this.countdownMain.getBoundingClientRect();
    this.countdownMain.classList.add('countdown-pop');

    if (!force) {
      if (key === 'n3' || key === 'n2' || key === 'n1') sound.sfx('tick');
      else if (key === 'go') sound.sfx('go');
    }
  }

  private readonly queueFit = (): void => {
    if (this.destroyed || this.fitQueued) return;
    this.fitQueued = true;
    requestAnimationFrame(() => {
      this.fitQueued = false;
      if (!this.destroyed) this.fitCanvas();
    });
  };

  private fitCanvas(): void {
    const rect = this.arenaZone.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const style = getComputedStyle(this.arenaZone);
    const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    const frameExtra = 12; // bordures + marge de sécurité
    const availW = Math.max(160, rect.width - padX - frameExtra);
    const availH = Math.max(140, rect.height - padY - frameExtra);
    const scale = Math.min(availW / CANVAS_W, availH / CANVAS_H);
    const width = Math.max(160, Math.floor(CANVAS_W * scale));
    const height = Math.max(139, Math.floor(CANVAS_H * scale));
    if (this.canvas.style.width === `${width}px` && this.canvas.style.height === `${height}px`) {
      return;
    }
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.arenaFrame.style.setProperty('--arena-scale', String(width / CANVAS_W));
  }
}
