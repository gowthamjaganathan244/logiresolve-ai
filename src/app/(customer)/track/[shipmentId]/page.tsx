import type { Metadata } from 'next';
import { TrackView } from '@/components/tracking/TrackView';

type Props = { params: Promise<{ shipmentId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { shipmentId } = await params;
  return { title: `Track ${decodeURIComponent(shipmentId).toUpperCase().slice(0, 20)}` };
}

export default async function TrackPage({ params }: Props) {
  const { shipmentId } = await params;
  return <TrackView key={shipmentId} shipmentId={decodeURIComponent(shipmentId).slice(0, 20)} />;
}
