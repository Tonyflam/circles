'use client';

import { MiniKit } from '@worldcoin/minikit-js';

/** Fire-and-forget native haptics — no-ops outside World App. */
export function haptic(
  kind: 'tap' | 'select' | 'success' | 'warning' | 'error' = 'tap',
): void {
  try {
    if (kind === 'tap') {
      void MiniKit.sendHapticFeedback({
        hapticsType: 'impact',
        style: 'light',
      });
    } else if (kind === 'select') {
      void MiniKit.sendHapticFeedback({ hapticsType: 'selection-changed' });
    } else {
      void MiniKit.sendHapticFeedback({
        hapticsType: 'notification',
        style: kind,
      });
    }
  } catch {
    // outside World App — ignore
  }
}
