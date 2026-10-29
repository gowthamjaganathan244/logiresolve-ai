'use client';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { AssistantPanel } from '@/components/assistant/AssistantPanel';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { StateFor, errorCode } from '@/components/ui/States';
import { useApiQuery } from '@/hooks/useApi';
import { useAssistant } from '@/hooks/useAssistant';
import { useUi } from '@/stores/ui-store';
import { ExceptionAlert, NeedHelpCard, PodCard, ShipmentSummaryCard, TrackingTimeline } from './TrackingCards';
import { ShipmentSearch } from './ShipmentSearch';
import { CaseManagementCard } from './CaseManagementCard';

function TrackSkeleton() {
  return (
    <div className="track-grid">
      <div className="stack">
        <div className="card summary">
          <Skeleton h={26} w="40%" />
          <Skeleton h={14} w="60%" style={{ marginTop: 12 }} />
          <Skeleton h={40} style={{ marginTop: 26 }} />
          <Skeleton h={56} style={{ marginTop: 26 }} />
        </div>
        <div className="card card-pad">
          <Skeleton h={14} w="30%" />
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} h={36} style={{ marginTop: 14 }} />
          ))}
        </div>
      </div>
      <div>
        <div className="card card-pad">
          <Skeleton h={18} w="50%" />
          <Skeleton h={120} style={{ marginTop: 16 }} />
        </div>
      </div>
    </div>
  );
}

export function TrackView({ shipmentId }: { shipmentId: string }) {
  const id = shipmentId.toUpperCase();
  const s = useApiQuery('getShipment', { shipmentId: id });
  const ev = useApiQuery('getTrackingEvents', { shipmentId: id });
  const cs = useApiQuery('getCasesForShipment', { shipmentId: id });
  const { send } = useAssistant(id);
  const pending = useUi((x) => x.pendingIntent);
  const fired = useRef(false);

  // The timeline loads and fails on its own; the page needs the shipment and its cases.
  const ready = s.data && cs.data;
  useEffect(() => {
    if (ready && pending && !fired.current) {
      fired.current = true;
      useUi.getState().set({ pendingIntent: null });
      void send(pending);
    }
  }, [ready, pending, send]);

  const crumbs = (
    <div className="crumbs">
      <Link href="/">Track</Link>
      <span>/</span>
      <span className="mono">{id}</span>
    </div>
  );
  const err = s.error ?? cs.error;
  if (err)
    return (
      <>
        {crumbs}
        <div className="card">
          {errorCode(err) === 'NOT_FOUND' ? (
            <>
              <div className="state">
                <div className="ico">
                  <Icon name="search" className="icon-lg" />
                </div>
                <h3>We couldn’t find {id}</h3>
                <p>Check the tracking number on your receipt. It starts with AU followed by 6 digits.</p>
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', padding: '0 20px 28px' }}>
                <div style={{ width: '100%', maxWidth: 520 }}>
                  <ShipmentSearch />
                </div>
              </div>
            </>
          ) : (
            <StateFor
              error={err}
              what="tracking"
              onRetry={() => {
                void s.refetch();
                void ev.refetch();
                void cs.refetch();
              }}
            />
          )}
        </div>
      </>
    );
  if (!ready)
    return (
      <>
        {crumbs}
        <TrackSkeleton />
      </>
    );
  const shipment = s.data;
  const open = cs.data.find((c) => c.status !== 'RESOLVED');
  const ask = (q: string) => {
    document.getElementById('as-body')?.scrollIntoView({ block: 'nearest' });
    void send(q);
  };
  return (
    <>
      {crumbs}
      <div className="track-grid">
        <div className="stack" id="t-left">
          <ShipmentSummaryCard s={shipment} />
          <ExceptionAlert s={shipment} />
          <PodCard s={shipment} />
          <TrackingTimeline s={shipment} events={ev.data} error={ev.error} onRetry={() => void ev.refetch()} />
          <CaseManagementCard shipment={shipment} cases={cs.data} />
          <NeedHelpCard s={shipment} onAsk={ask} />
        </div>
        <div id="t-right">
          <AssistantPanel shipment={shipment} caseId={open?.caseId ?? null} />
        </div>
      </div>
    </>
  );
}
