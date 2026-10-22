'use client';
import { useSyncExternalStore } from 'react';
import { clock } from '@/lib/utilities/time';

/**
 * One shared 1-second ticker for every live timer on the page (queue waits, call durations, SLA
 * countdowns, the demo clock). Starts when the first component subscribes and stops when the last
 * one unmounts. Returns 0 during server rendering so time-based text never causes a hydration mismatch.
 */
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let snapshot = 0;
function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!timer) {
    snapshot = clock.now();
    timer = setInterval(() => {
      snapshot = clock.now();
      listeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    listeners.delete(cb);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}
const getSnapshot = () => snapshot || (snapshot = clock.now());
const getServerSnapshot = () => 0;

export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
