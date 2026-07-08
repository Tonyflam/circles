'use client';

import { publicClient } from '@/lib/circles';
import { MiniKit } from '@worldcoin/minikit-js';
import { useWaitForUserOperationReceipt } from '@worldcoin/minikit-react';
import { useCallback, useEffect, useRef, useState } from 'react';

export type TxState = 'pending' | 'success' | 'failed' | undefined;

interface CalldataTx {
  to: string;
  data: string;
  value?: string;
}

/**
 * Shared MiniKit transaction hook (template pattern):
 * 1. MiniKit.sendTransaction on World Chain (chainId 480)
 * 2. poll the user-operation receipt
 * 3. surface pending/success/failed + invoke onSuccess once confirmed
 */
export function useSendTx(onSuccess?: () => void) {
  const [state, setState] = useState<TxState>(undefined);
  const [userOpHash, setUserOpHash] = useState('');
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  const { isSuccess, isError } = useWaitForUserOperationReceipt({
    client: publicClient,
    userOpHash,
  });

  useEffect(() => {
    if (!userOpHash) return;
    if (isSuccess) {
      setState('success');
      setUserOpHash('');
      onSuccessRef.current?.();
      const t = setTimeout(() => setState(undefined), 2500);
      return () => clearTimeout(t);
    }
    if (isError) {
      setState('failed');
      setUserOpHash('');
      const t = setTimeout(() => setState(undefined), 2500);
      return () => clearTimeout(t);
    }
  }, [isSuccess, isError, userOpHash]);

  const send = useCallback(async (transactions: CalldataTx[]) => {
    setState('pending');
    try {
      const result = await MiniKit.sendTransaction({
        chainId: 480,
        transactions,
      });
      const hash = result.data?.userOpHash;
      if (!hash) throw new Error('No userOpHash returned');
      setUserOpHash(hash);
    } catch (err) {
      console.error('Transaction failed:', err);
      setState('failed');
      setTimeout(() => setState(undefined), 2500);
    }
  }, []);

  return { state, send, busy: state === 'pending' };
}
