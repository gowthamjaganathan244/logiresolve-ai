/** Minimal credit line shown at the foot of every screen. */
export function SiteFooter({ className = '' }: { className?: string }) {
  return (
    <footer className={`site-footer ${className}`.trim()}>
      Developed by <span className="site-footer-name">Gowtham</span>
    </footer>
  );
}
