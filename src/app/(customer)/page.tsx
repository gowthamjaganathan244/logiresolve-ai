import { Icon, type IconName } from '@/components/ui/Icon';
import { ShipmentSearch } from '@/components/tracking/ShipmentSearch';

const POINTS: [IconName, string, string][] = [
  ['clock', 'Scan gaps flagged early', 'If a parcel stops moving longer than its service allows, you see it here first.'],
  ['shield', 'Answers checked against policy', 'The assistant shows which delivery policy applies before it suggests anything.'],
  ['user', 'A person when it matters', 'Refunds, claims and missing parcels go to a support specialist.'],
];

export default function HomePage() {
  return (
    <>
      <section className="hero" aria-labelledby="h-title">
        <div className="eyebrow">Parcel tracking</div>
        <h1 id="h-title" style={{ marginTop: 10 }}>
          Where is your <span className="accent-word">shipment?</span>
        </h1>
        <p>Enter the tracking number from your receipt or delivery email.</p>
        <ShipmentSearch samples />
      </section>
      <section className="points" aria-label="What tracking covers">
        {POINTS.map(([i, h, p]) => (
          <div key={h} className="card point">
            <span className="ico">
              <Icon name={i} />
            </span>
            <div>
              <h3>{h}</h3>
              <p>{p}</p>
            </div>
          </div>
        ))}
      </section>
    </>
  );
}
