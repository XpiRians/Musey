'use client';

import { useCallback, useRef, useState } from 'react';
import type React from 'react';

interface UseSwipeBackOptions {
  enabled: boolean;
  onBack: () => void;
  edgePx?: number;
}

interface SwipeStart {
  x: number;
  y: number;
  startTime: number;
  locked: boolean;
}

function shouldIgnoreTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[data-swipe-ignore="true"]')) return true;
  if (target.closest('canvas, input[type="range"]')) return true;
  return false;
}

export function useSwipeBack({
  enabled,
  onBack,
  edgePx = 24,
}: UseSwipeBackOptions) {
  const startRef = useRef<SwipeStart | null>(null);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const reset = useCallback(() => {
    startRef.current = null;
    setIsDragging(false);
    setDragX(0);
  }, []);

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (!enabled || e.touches.length !== 1) {
        startRef.current = null;
        return;
      }
      if (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        !window.matchMedia('(pointer: coarse)').matches
      ) {
        startRef.current = null;
        return;
      }
      if (shouldIgnoreTarget(e.target)) {
        startRef.current = null;
        return;
      }

      const touch = e.touches[0];
      if (!touch || touch.clientX > edgePx) {
        startRef.current = null;
        return;
      }

      startRef.current = {
        x: touch.clientX,
        y: touch.clientY,
        startTime: performance.now(),
        locked: false,
      };
    },
    [edgePx, enabled],
  );

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    const start = startRef.current;
    if (!start || e.touches.length !== 1) return;
    const touch = e.touches[0];
    if (!touch) return;

    const dx = touch.clientX - start.x;
    const dy = Math.abs(touch.clientY - start.y);

    if (!start.locked) {
      if (dx > 12 && dx > dy * 1.35) {
        start.locked = true;
        setIsDragging(true);
      } else if (dy > 14 || dx < -8) {
        startRef.current = null;
        setIsDragging(false);
        setDragX(0);
        return;
      }
    }

    if (start.locked && dx > 0) {
      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setDragX(reducedMotion ? 1 : Math.min(window.innerWidth, dx));
    }
  }, []);

  const onTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      const start = startRef.current;
      startRef.current = null;
      setIsDragging(false);
      setDragX(0);

      if (!start?.locked) return;
      const touch = e.changedTouches[0];
      if (!touch) return;

      const dx = Math.max(0, touch.clientX - start.x);
      const elapsed = Math.max(1, performance.now() - start.startTime);
      const velocity = dx / elapsed; // px/ms
      const widthThreshold =
        typeof window !== 'undefined'
          ? Math.min(window.innerWidth * 0.35, 145)
          : 120;

      if (dx >= widthThreshold || (velocity >= 0.45 && dx >= 44)) {
        onBack();
      }
    },
    [onBack],
  );

  return {
    dragX,
    isDragging,
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: reset,
    },
  };
}
