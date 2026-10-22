import type { CSSProperties, ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

export function Notice({
  tone = '',
  icon = 'info',
  children,
  style,
  role,
}: {
  tone?: '' | 'info' | 'ok' | 'warn' | 'bad';
  icon?: IconName;
  children: ReactNode;
  style?: CSSProperties;
  role?: string;
}) {
  return (
    <div className={`notice${tone ? ' ' + tone : ''}`} style={style} role={role}>
      <Icon name={icon} />
      {children}
    </div>
  );
}
