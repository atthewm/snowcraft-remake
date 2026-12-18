'use client';

import React from 'react';
import { GameState } from '@/game/types';
import { levels } from '@/game/levels/levelData';

interface HUDProps {
  state: GameState;
}

export default function HUD({ state }: HUDProps) {
  const playerUnits = state.units.filter(u => u.team === 'red');
  const enemyUnits = state.units.filter(u => u.team === 'green');
  const playersAlive = playerUnits.filter(u => !u.isKnockedOut).length;
  const enemiesAlive = enemyUnits.filter(u => !u.isKnockedOut).length;
  const levelName = levels[Math.min(state.level - 1, levels.length - 1)]?.name ?? '';

  return (
    <div className="order-first flex shrink-0 items-center justify-between gap-2 p-3 pointer-events-none font-game">
      {/* Level info */}
      <div className="bg-slate-700 text-white px-2 sm:px-3 py-1 rounded-lg">
        <div className="text-lg font-bold">Level {state.level}</div>
        <div className="text-sm text-slate-100">{levelName}</div>
        <div className="text-yellow-300">Score: {state.score}</div>
      </div>

      {/* Team status */}
      <div className="order-last flex flex-col gap-1 sm:flex-row sm:gap-3">
        {/* Player team */}
        <div className="bg-slate-700 text-white px-2 sm:px-3 py-1 rounded-lg flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-red-500"></div>
          <span className="text-lg">{playersAlive}/{playerUnits.length}</span>
        </div>

        {/* Enemy team */}
        <div className="bg-slate-700 text-white px-2 sm:px-3 py-1 rounded-lg flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-green-500"></div>
          <span className="text-lg">{enemiesAlive}/{enemyUnits.length}</span>
        </div>
      </div>

      {/* Selected unit info */}
      {state.selectedUnitId && (() => {
        const selected = state.units.find(u => u.id === state.selectedUnitId);
        if (!selected || selected.isKnockedOut) return null;
        return (
          <div className="bg-slate-700 text-white px-2 sm:px-3 py-1 rounded-lg">
            <div className="text-sm text-slate-100">Player {playerUnits.indexOf(selected) + 1}</div>
            <div className="flex items-center gap-2 mt-1">
              <span>HP:</span>
              <div className="w-12 sm:w-20 h-2 bg-gray-600 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-[width]"
                  style={{
                    width: `${(selected.hp / selected.maxHp) * 100}%`,
                    backgroundColor: selected.hp > 50 ? '#2ecc71' : selected.hp > 25 ? '#f39c12' : '#e74c3c',
                  }}
                />
              </div>
              <span className="text-xs">{Math.ceil(selected.hp)}</span>
            </div>
            {selected.cooldown > 0 && (
              <div className="text-xs text-yellow-300">Reloading...</div>
            )}
          </div>
        );
      })()}

      {/* Controls hint */}
      <div className="hidden md:block bg-slate-700 text-white px-3 py-1 rounded-lg text-base leading-tight">
        <div>LMB: Select / Charge throw</div>
        <div>RMB: Move</div>
        <div>N: Next unit | Esc: Pause</div>
      </div>
    </div>
  );
}
