'use client';

import { walletAuth } from '@/auth/wallet';
import { useMiniKit } from '@worldcoin/minikit-js/minikit-provider';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

/**
 * Silent in-place wallet auth for deep-linked pages (e.g. circle invites).
 * If the app is opened inside World App at a protected path without a
 * session, authenticate without navigating away, then refresh so server
 * components pick up the new session.
 */
export const AutoAuth = () => {
  const { isInstalled } = useMiniKit();
  const { status, update } = useSession();
  const router = useRouter();
  const attempted = useRef(false);

  useEffect(() => {
    if (
      isInstalled === true &&
      status === 'unauthenticated' &&
      !attempted.current
    ) {
      attempted.current = true;
      walletAuth({ redirect: false })
        .then(async () => {
          await update();
          router.refresh();
        })
        .catch((error) => {
          console.error('Auto wallet authentication error', error);
        });
    }
  }, [isInstalled, status, update, router]);

  return null;
};
