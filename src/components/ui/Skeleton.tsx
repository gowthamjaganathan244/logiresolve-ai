import type { CSSProperties } from 'react';

export function Skeleton({ h, w = '100%', style }: { h: number; w?: string; style?: CSSProperties }) {
  return <div className="skel" style={{ height: h, width: w, ...style }} aria-hidden="true" />;
}
