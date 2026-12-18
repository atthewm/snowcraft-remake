import { GameState, InputState, Vec2, Difficulty } from './types';
import { FIXED_DT, MAX_DT, MOVEMENT_RANGE, UNIT_RADIUS } from './constants';
import {
  createInitialState,
  setupLevel,
  healPlayerUnits,
  updateScreenShake,
  checkWinCondition,
  getSelectedUnit,
} from './state';
import { updateMovement, moveUnitTo } from './systems/movement';
import { startCharge, updateCharge, releaseThrow, updateSnowballs, updateCooldowns } from './systems/combat';
import { detectCollisions, resolveCollisions, removeOutOfBounds } from './systems/collision';
import { updateParticles, createChargeParticle } from './systems/particles';
import { updateAI } from './systems/ai';
import { render, screenToWorld } from './renderer';
import {
  playThrow,
  playHit,
  playKnockout,
  playSelect,
  playLevelComplete,
  playGameOver,
  playClick,
} from './audio/soundManager';
import { vecDist, pointInCircle } from '@/lib/utils';
import { levels } from './levels/levelData';
import { trackEvent } from '@/lib/analytics';

export class GameEngine {
  state: GameState;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private animFrame: number = 0;
  private lastTime: number = 0;
  private accumulator: number = 0;
  private input: InputState;
  private mouseWorldPos: Vec2 | null = null;
  private running: boolean = false;
  private chargeParticleTimer: number = 0;
  private wasReloading = false;
  private onPhaseChange?: (phase: string) => void;
  private groundCanvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  private groundArenaW: number = 0;
  private groundArenaH: number = 0;

  constructor(
    canvas: HTMLCanvasElement,
    onPhaseChange?: (phase: string) => void,
    private onHudChange?: () => void
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.state = createInitialState();
    this.onPhaseChange = onPhaseChange;
    this.input = {
      mouseX: 0,
      mouseY: 0,
      mouseDown: false,
      mouseJustPressed: false,
      mouseJustReleased: false,
      rightMouseDown: false,
      rightMouseJustPressed: false,
      keys: new Set(),
      keysJustPressed: new Set(),
    };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  stop(): void {
    this.running = false;
    if (this.animFrame) {
      cancelAnimationFrame(this.animFrame);
    }
  }

  setPhase(phase: GameState['phase']): void {
    this.cancelInput();
    this.state.phase = phase;
    this.onPhaseChange?.(phase);
  }

  startGame(difficulty?: Difficulty): void {
    this.state = createInitialState();
    this.state.phase = 'playing';
    this.state.level = 1;
    this.state.score = 0;
    this.state.difficulty = difficulty ?? 'normal';
    this.groundCanvas = null; // Reset cached ground
    setupLevel(this.state);
    this.onPhaseChange?.('playing');
    trackEvent('level_start', { level: 1, difficulty: this.state.difficulty });
  }

  startFromLevel(level: number, difficulty: Difficulty): void {
    this.state = createInitialState();
    this.state.phase = 'playing';
    this.state.level = level;
    this.state.score = 0;
    this.state.difficulty = difficulty;
    this.groundCanvas = null;
    setupLevel(this.state);
    this.onPhaseChange?.('playing');
    trackEvent('level_start', { level, difficulty });
  }

  nextLevel(): void {
    // Heal surviving player units
    healPlayerUnits(this.state);

    this.state.level++;
    if (this.state.level > levels.length) {
      this.state.phase = 'victory';
      this.onPhaseChange?.('victory');
      trackEvent('victory', { score: this.state.score, difficulty: this.state.difficulty });
    } else {
      this.groundCanvas = null; // Reset cached ground for new arena size
      setupLevel(this.state);
      this.state.phase = 'playing';
      this.onPhaseChange?.('playing');
      trackEvent('level_start', { level: this.state.level, difficulty: this.state.difficulty });
    }
  }

  restartLevel(): void {
    this.groundCanvas = null;
    setupLevel(this.state);
    this.state.phase = 'playing';
    this.onPhaseChange?.('playing');
    trackEvent('level_start', { level: this.state.level, difficulty: this.state.difficulty });
  }

  getGroundCanvas(): OffscreenCanvas | HTMLCanvasElement | null {
    return this.groundCanvas;
  }

  setGroundCanvas(canvas: OffscreenCanvas | HTMLCanvasElement): void {
    this.groundCanvas = canvas;
    this.groundArenaW = this.state.arenaWidth;
    this.groundArenaH = this.state.arenaHeight;
  }

  isGroundCacheDirty(): boolean {
    return !this.groundCanvas ||
      this.groundArenaW !== this.state.arenaWidth ||
      this.groundArenaH !== this.state.arenaHeight;
  }

  cancelInput(): void {
    this.input.mouseDown = this.input.mouseJustPressed = this.input.mouseJustReleased = false;
    this.input.rightMouseDown = this.input.rightMouseJustPressed = false;
    this.input.keys.clear();
    this.input.keysJustPressed.clear();
    const selected = getSelectedUnit(this.state);
    if (selected) {
      selected.isCharging = false;
      selected.throwCharge = 0;
    }
  }

  // Resolve selection at contact, before a held press can turn into a throw.
  selectAt(x: number, y: number, touch: boolean): boolean {
    const { camera, arenaWidth, arenaHeight, units } = this.state;
    const point = screenToWorld(x, y, this.canvas.width, this.canvas.height, camera, arenaWidth, arenaHeight);
    const radius = touch ? Math.max(UNIT_RADIUS + 4, 22 / camera.scale) : UNIT_RADIUS + 4;
    const player = units
      .filter(u => u.team === 'red' && !u.isKnockedOut && pointInCircle(point, u.pos, radius))
      .sort((a, b) => vecDist(point, a.pos) - vecDist(point, b.pos))[0];
    if (!player) return false;
    this.cancelInput();
    this.state.selectedUnitId = player.id;
    playSelect();
    return true;
  }

  handleMouseDown(x: number, y: number, button: number): void {
    if (button === 0) {
      // On mobile (inputMode), remap touch based on mode
      if (this.state.inputMode === 'move') {
        this.input.rightMouseDown = true;
        this.input.rightMouseJustPressed = true;
      } else {
        this.input.mouseDown = true;
        this.input.mouseJustPressed = true;
      }
    } else if (button === 2) {
      this.input.rightMouseDown = true;
      this.input.rightMouseJustPressed = true;
    }
    this.input.mouseX = x;
    this.input.mouseY = y;
  }

  handleMouseUp(x: number, y: number, button: number): void {
    if (button === 0) {
      if (this.state.inputMode === 'move') {
        this.input.rightMouseDown = false;
      } else {
        this.input.mouseDown = false;
        this.input.mouseJustReleased = true;
      }
    } else if (button === 2) {
      this.input.rightMouseDown = false;
    }
    this.input.mouseX = x;
    this.input.mouseY = y;
  }

  handleMouseMove(x: number, y: number): void {
    this.input.mouseX = x;
    this.input.mouseY = y;
  }

  handleKeyDown(key: string): void {
    this.input.keys.add(key);
    this.input.keysJustPressed.add(key);
  }

  handleKeyUp(key: string): void {
    this.input.keys.delete(key);
    this.input.keysJustPressed.delete(key);
    // Space bar release triggers throw release
    if (key === ' ' && this.state.phase === 'playing') {
      const selected = getSelectedUnit(this.state);
      if (selected && selected.isCharging && this.mouseWorldPos) {
        releaseThrow(selected, this.mouseWorldPos, this.state);
        playThrow(selected.throwCharge);
      }
    }
  }

  private loop = (now: number): void => {
    if (!this.running) return;

    const rawDt = (now - this.lastTime) / 1000;
    const dt = Math.min(rawDt, MAX_DT);
    this.lastTime = now;

    this.updateCamera();

    // Convert mouse to world coords
    this.mouseWorldPos = screenToWorld(
      this.input.mouseX,
      this.input.mouseY,
      this.canvas.width,
      this.canvas.height,
      this.state.camera,
      this.state.arenaWidth,
      this.state.arenaHeight
    );

    if (this.state.phase === 'playing') {
      this.accumulator += dt;
      while (this.accumulator >= FIXED_DT) {
        this.fixedUpdate(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
    }

    // Render
    render(this.ctx, this.state, this.canvas.width, this.canvas.height, this.mouseWorldPos, this);

    this.animFrame = requestAnimationFrame(this.loop);
  };

  private fixedUpdate(dt: number): void {
    this.handlePlayingInput();
    // Consume each input once, even on screens that paint faster than the physics tick.
    this.input.mouseJustPressed = false;
    this.input.mouseJustReleased = false;
    this.input.rightMouseJustPressed = false;
    this.input.keysJustPressed.clear();

    // Update systems
    updateMovement(this.state.units, this.state.obstacles, this.state.arenaWidth, this.state.arenaHeight, dt);
    updateSnowballs(this.state.snowballs, dt);
    updateCooldowns(this.state.units, dt);

    // Update charges
    for (const unit of this.state.units) {
      updateCharge(unit, dt);
    }

    // Charge particles
    const selected = getSelectedUnit(this.state);
    if (selected && selected.isCharging) {
      this.chargeParticleTimer -= dt;
      if (this.chargeParticleTimer <= 0) {
        this.state.particles.push(createChargeParticle(selected.pos.x, selected.pos.y, selected.throwCharge));
        this.chargeParticleTimer = 0.05;
      }
    }

    // Collisions
    const collisions = detectCollisions(this.state);
    if (collisions.unitHits.length > 0) {
      const hadKnockouts = this.state.units.filter(u => u.isKnockedOut).length;
      resolveCollisions(this.state, collisions);
      const nowKnockouts = this.state.units.filter(u => u.isKnockedOut).length;

      for (const hit of collisions.unitHits) {
        playHit();
      }
      if (nowKnockouts > hadKnockouts) {
        playKnockout();
      }
    } else if (collisions.obstacleHits.length > 0) {
      resolveCollisions(this.state, collisions);
      playHit();
    }

    // Update the visible status without rendering React every frame.
    const reloading = (selected?.cooldown ?? 0) > 0;
    if (collisions.unitHits.length || reloading !== this.wasReloading) {
      this.wasReloading = reloading;
      this.onHudChange?.();
    }

    removeOutOfBounds(this.state);

    // AI
    updateAI(this.state, dt);

    // Particles
    this.state.particles = updateParticles(this.state.particles, dt);

    // Screen shake
    updateScreenShake(this.state, dt);

    // Win/lose check
    const result = checkWinCondition(this.state);
    if (result === 'level_complete') {
      this.state.score += 100 * this.state.level;
      // Bonus for surviving units
      const alive = this.state.units.filter(u => u.team === 'red' && !u.isKnockedOut);
      this.state.score += alive.length * 50;
      playLevelComplete();
      this.state.phase = 'level_complete';
      this.state.levelTransitionTimer = 2;
      this.onPhaseChange?.('level_complete');
      trackEvent('level_complete', { level: this.state.level, score: this.state.score });
    } else if (result === 'game_over') {
      playGameOver();
      this.state.phase = 'game_over';
      this.onPhaseChange?.('game_over');
      trackEvent('game_over', { level: this.state.level, score: this.state.score });
    }

    // Level transition timer
    if (this.state.phase === 'level_complete') {
      this.state.levelTransitionTimer -= dt;
    }
  }

  private handlePlayingInput(): void {
    if (!this.mouseWorldPos) return;
    const worldPos = this.mouseWorldPos;
    const selected = getSelectedUnit(this.state);

    // A quick touch may begin and end before the same update.
    const charging = this.input.mouseDown || this.input.mouseJustPressed || this.input.keysJustPressed.has(' ');
    if (charging && selected && !selected.isCharging) {
      startCharge(selected);
    }

    // Mouse released - release throw or move
    if (this.input.mouseJustReleased) {
      if (selected && selected.isCharging) {
        releaseThrow(selected, worldPos, this.state);
        playThrow(selected.throwCharge);
      }
    }

    // Right click to move
    if (this.input.rightMouseJustPressed && selected && !selected.isKnockedOut) {
      if (!selected.isCharging) {
        moveUnitTo(selected, worldPos, MOVEMENT_RANGE);
        playClick();
      }
    }
  }

  private updateCamera(): void {
    const scaleX = this.canvas.width / this.state.arenaWidth;
    const scaleY = this.canvas.height / this.state.arenaHeight;
    const fitScale = Math.min(scaleX, scaleY) * 0.95;

    this.state.camera.scale = fitScale;
    this.state.camera.x = 0;
    this.state.camera.y = 0;
  }

  resize(width: number, height: number): void {
    this.canvas.width = width;
    this.canvas.height = height;
    this.updateCamera();
  }

  getState(): GameState {
    return this.state;
  }
}
