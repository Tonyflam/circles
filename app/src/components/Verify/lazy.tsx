'use client';
import dynamic from 'next/dynamic';

/**
 * Lazy client-side wrapper for Verify. IDKit (incl. WASM) is heavy; loading
 * it in the profile page's initial bundle crashed low-memory webviews.
 * This defers the chunk until after paint, off the critical path.
 */
export const VerifyLazy = dynamic(
  () => import('./index').then((m) => ({ default: m.Verify })),
  { ssr: false, loading: () => null },
);
