'use client';

import React, { useRef, useEffect, useCallback } from 'react';
import { GameEngine } from '@/game/engine';

interface GameCanvasProps {
  engineRef: React.MutableRefObject<GameEngine | null>;
  onPhaseChange: (phase: string) => void;
  playing: boolean;
  onNextUnit: () => void;
  onHudChange: () => void;
}

export default function GameCanvas({ engineRef, onPhaseChange, playing, onNextUnit, onHudChange }: GameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleResize = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (!w || !h || (w === canvas.width && h === canvas.height)) return;
    pointer.current = null;
    engineRef.current?.cancelInput();

    engineRef.current?.resize(w, h);
  }, [engineRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new GameEngine(canvas, onPhaseChange, onHudChange);
    engineRef.current = engine;

    handleResize();
    engine.start();

    const ro = new ResizeObserver(handleResize);
    const container = containerRef.current;
    if (container) ro.observe(container);

    return () => {
      engine.stop();
      ro.disconnect();
      engineRef.current = null;
    };
  }, [engineRef, onPhaseChange, onHudChange, handleResize]);

  useEffect(() => {
    pointer.current = null;
    if (playing) canvasRef.current?.focus({ preventScroll: true });
  }, [playing]);

  function cancel() {
    pointer.current = null;
    engineRef.current?.cancelInput();
  }

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * canvas.width / rect.width,
      y: (e.clientY - rect.top) * canvas.height / rect.height,
    };
  }

  return (
    <div ref={containerRef} className="relative flex-1 min-h-0">
      <canvas
        ref={canvasRef}
        className="block w-full h-full cursor-crosshair"
        role="application"
        aria-label="SnowCraft battlefield. N selects the next player. Point to aim. Hold Space to charge and release to throw. Escape pauses."
        aria-hidden={!playing}
        tabIndex={playing ? 0 : -1}
        onKeyDown={e => {
          if (!playing || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
          const key = e.key.toLowerCase();
          if (!['escape', 'n', ' '].includes(key)) return;
          e.preventDefault();
          if (e.repeat) return;
          if (key === 'escape') engineRef.current?.setPhase('paused');
          else if (key === 'n') onNextUnit();
          else engineRef.current?.handleKeyDown(key);
        }}
        onKeyUp={e => {
          if (playing && e.key === ' ') engineRef.current?.handleKeyUp(e.key);
        }}
        onBlur={cancel}
        onContextMenu={e => e.preventDefault()}
        onPointerDown={e => {
          const engine = engineRef.current;
          if (!engine || !playing || !e.isPrimary || pointer.current !== null || ![0, 2].includes(e.button)) return;
          e.currentTarget.focus({ preventScroll: true });
          const { x, y } = point(e);
          if (e.button === 0 && engine.state.inputMode === 'throw' && engine.selectAt(x, y, e.pointerType === 'touch')) {
            onHudChange();
            return;
          }
          pointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          engine.handleMouseDown(x, y, e.button);
        }}
        onPointerMove={e => {
          if (pointer.current !== e.pointerId && !(pointer.current === null && e.pointerType === 'mouse')) return;
          const { x, y } = point(e);
          engineRef.current?.handleMouseMove(x, y);
        }}
        onPointerUp={e => {
          if (pointer.current !== e.pointerId) return;
          const { x, y } = point(e);
          if (x < 0 || y < 0 || x >= e.currentTarget.width || y >= e.currentTarget.height) return cancel();
          pointer.current = null;
          engineRef.current?.handleMouseUp(x, y, e.button);
        }}
        onPointerCancel={e => { if (pointer.current === e.pointerId) cancel(); }}
        onLostPointerCapture={e => { if (pointer.current === e.pointerId) cancel(); }}
      />
    </div>
  );
}
