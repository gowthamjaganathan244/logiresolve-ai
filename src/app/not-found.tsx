import Link from 'next/link';
import { CustomerShell } from '@/components/navigation/Shells';
import { Icon } from '@/components/ui/Icon';

export default function NotFound() {
  return (
    <CustomerShell>
      <div className="card" style={{ maxWidth: 560, margin: '40px auto' }}>
        <div className="state err" role="alert">
          <div className="ico">
            <Icon name="alert" className="icon-lg" />
          </div>
          <h3>Page not found</h3>
          <p>This address doesn’t match a page in LogiResolve.</p>
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 24 }}>
          <Link className="btn" href="/">
            <Icon name="arrowL" />
            Back to tracking
          </Link>
        </div>
      </div>
    </CustomerShell>
  );
}
