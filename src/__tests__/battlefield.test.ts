import { GameEngine } from '@/game/engine';
import { levels } from '@/game/levels/levelData';
import { screenToWorld } from '@/game/renderer';
import { startCharge } from '@/game/systems/combat';

jest.mock('@/game/audio/soundManager', () => ({ playSelect: jest.fn() }));

function game() {
  const engine = new GameEngine({ getContext: () => ({}) } as unknown as HTMLCanvasElement);
  engine.startGame();
  return engine;
}

it.each([[382, 414], [390, 640], [669, 698], [951, 516], [1440, 796]])(
  'fits the whole level in a %i by %i field and maps both edges back to world coordinates',
  (width, height) => {
    const engine = game();
    for (const level of levels) {
      engine.startFromLevel(level.id, 'normal');
      engine.resize(width, height);
      const { arenaWidth, arenaHeight, camera, units } = engine.state;
      const x = (width - camera.scale * arenaWidth) / 2;
      const y = (height - camera.scale * arenaHeight) / 2;
      expect(x).toBeGreaterThan(0);
      expect(y).toBeGreaterThan(0);
      for (const { pos } of units) {
        const point = screenToWorld(x + camera.scale * pos.x, y + camera.scale * pos.y,
          width, height, camera, arenaWidth, arenaHeight);
        expect(point.x).toBeCloseTo(pos.x);
        expect(point.y).toBeCloseTo(pos.y);
      }
    }
  },
);

it('allows a near touch on a scaled player without firing, including after resize', () => {
  const engine = game();
  engine.resize(390, 640);
  expect(engine.selectAt(63, 320, false)).toBe(false);
  expect(engine.selectAt(63, 320, true)).toBe(true);
  expect(engine.state.selectedUnitId).toBe(engine.state.units[1].id);
  engine.resize(800, 600);
  expect(engine.selectAt(96, 442.5, false)).toBe(true);
  expect(engine.state.selectedUnitId).toBe(engine.state.units[2].id);
  expect(engine.state.snowballs).toHaveLength(0);
});

it('clears a pending throw when the field pauses', () => {
  const engine = game();
  const player = engine.state.units[0];
  startCharge(player);
  engine.setPhase('paused');
  expect(player.isCharging).toBe(false);
  engine.setPhase('playing');
  engine.handleKeyUp(' ');
  expect(engine.state.snowballs).toHaveLength(0);
});
