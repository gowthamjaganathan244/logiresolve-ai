'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { demoControl } from '@/lib/api/client';
import { ROLES } from '@/lib/domain/roles';
import { isDemoMode } from '@/lib/configuration/public';
import { useSession } from '@/providers/SessionProvider';
import { useAssistantStore } from '@/stores/assistant-store';
import { toast } from '@/stores/toast-store';
import { DEFAULT_CASE_FILTERS, DEFAULT_MON_FILTERS, useUi } from '@/stores/ui-store';
import { RoleGrid } from './SignInModal';

const SIM_MODES: [string, string][] = [
  ['none', 'Normal'],
  ['error', 'Service error (all requests)'],
  ['timeout', 'Timeout (all requests)'],
  ['actions-timeout', 'Actions time out'],
  ['actions-error', 'Actions fail'],
];
const JUMPS: [string, string][] = [
  ['/track/AU938472', 'Track AU938472'],
  ['/ops/agent', 'Agent workspace'],
  ['/ops/monitor', 'Monitoring'],
  ['/ops/cases/C-83884', 'Case C-83884'],
  ['/ops/admin', 'Admin'],
];

/** The visible "Demo" indicator and controls: role switcher, deep links, fault injection and reset. */
export function DemoControls() {
  const { role } = useSession();
  const open = useUi((s) => s.demoMenu);
  const set = useUi((s) => s.set);
  const [sim, setSim] = useState('none');
  const qc = useQueryClient();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isDemoMode()) return;
    fetch('/api/demo', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { simMode?: string }) => d.simMode && setSim(d.simMode))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!ref.current?.contains(t) && !t.closest('.rail-foot')) set({ demoMenu: false });
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && set({ demoMenu: false });
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, set]);

  if (!isDemoMode()) return null;

  const changeSim = async (mode: string) => {
    const r = await demoControl({ action: 'sim', mode });
    if (r.ok) {
      setSim(mode);
      toast(mode === 'none' ? 'API simulation back to normal' : `Simulating: ${SIM_MODES.find((m) => m[0] === mode)?.[1]}`);
    } else toast('Couldn’t change the simulation mode.');
  };
  const reset = async () => {
    const r = await demoControl({ action: 'reset' });
    if (!r.ok) return toast('Couldn’t reset the demo data.');
    setSim('none');
    useAssistantStore.getState().clear();
    set({
      caseFilters: DEFAULT_CASE_FILTERS,
      monFilters: DEFAULT_MON_FILTERS,
      monNotice: {},
      selectedCase: null,
      agent: { selected: null, guide: {}, status: 'Available', flash: null },
    });
    await qc.resetQueries();
    toast('Demo data reset to the starting scenario');
  };

  return (
    <div className="demo" id="demo" ref={ref}>
      {open && (
        <div className="card demo-menu" role="dialog" aria-label="Demo controls">
          <div className="eyebrow" style={{ padding: '6px 10px' }}>
            View as
          </div>
          <RoleGrid onPick={() => set({ demoMenu: false })} />
          <hr />
          <div className="eyebrow" style={{ padding: '6px 10px' }}>
            Jump to
          </div>
          {JUMPS.map(([href, label]) => (
            <Link key={href} className="m" href={href} onClick={() => set({ demoMenu: false })}>
              <span>{label}</span>
              <code>{href}</code>
            </Link>
          ))}
          <hr />
          <label className="field" style={{ padding: '4px 10px 8px' }}>
            <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Simulate the API</span>
            <select className="select" id="sim-mode" value={sim} onChange={(e) => void changeSim(e.target.value)}>
              {SIM_MODES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <div style={{ padding: '0 10px 8px' }}>
            <button className="btn btn-sm" type="button" onClick={() => void reset()} style={{ width: '100%' }}>
              Reset demo data
            </button>
          </div>
          <div className="faint" style={{ fontSize: 11.5, padding: '0 10px 6px' }}>
            Demonstration mode. AWS services aren’t connected, so every action is simulated.
          </div>
        </div>
      )}
      <button className="demo-btn" type="button" aria-expanded={open} onClick={() => set({ demoMenu: !open })}>
        Demo · {ROLES[role].label}
        {sim !== 'none' ? ' · fault on' : ''}
      </button>
    </div>
  );
}
