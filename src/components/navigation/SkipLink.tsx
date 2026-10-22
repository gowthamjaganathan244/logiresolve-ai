'use client';
export function SkipLink() {
  return (
    <button className="skip" type="button" onClick={() => document.getElementById('main')?.focus()}>
      Skip to main content
    </button>
  );
}
