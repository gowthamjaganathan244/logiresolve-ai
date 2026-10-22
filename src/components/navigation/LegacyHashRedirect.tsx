'use client';
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';

/** The prototype used hash routes (#ops.cases.C-83921). Old links and bookmarks redirect to the real routes. */
const LEGACY: Record<string, string> = {
  track: '/track/AU938472',
  cases: '/ops/cases',
  case: '/ops/cases/C-83921',
  analytics: '/ops/analytics',
  home: '/',
};
export function legacyHashToPath(hash: string): string | null {
  const h = hash.replace(/^#/, '');
  if (!h) return null;
  if (LEGACY[h]) return LEGACY[h];
  if (!/^[\w.-]+$/.test(h)) return null;
  return '/' + h.split('.').map(encodeURIComponent).join('/');
}

export function LegacyHashRedirect() {
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (path !== '/') return;
    const target = legacyHashToPath(window.location.hash);
    if (target && target !== '/') router.replace(target);
  }, [path, router]);
  return null;
}
