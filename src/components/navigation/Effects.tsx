'use client';
import { useEffect } from 'react';

/** Adds .is-ops to <body> while an operations screen is mounted (denser styles). */
export function OpsBodyClass() {
  useEffect(() => {
    document.body.classList.add('is-ops');
    return () => document.body.classList.remove('is-ops');
  }, []);
  return null;
}
