import { MiniKit } from '@worldcoin/minikit-js';

/**
 * Ask the user to enable notifications for the mini app.
 *
 * Called right after "first value delivered" moments (joining or creating a
 * circle) per World's notification guidelines. All outcomes are non-fatal:
 * already granted / already asked / user rejection are silently ignored.
 */
export async function askNotificationPermission(): Promise<void> {
  try {
    if (!MiniKit.isInstalled()) return;
    await MiniKit.requestPermission({
      permission: 'notifications' as Parameters<
        typeof MiniKit.requestPermission
      >[0]['permission'],
    });
  } catch {
    /* already granted, already requested, or rejected — all fine */
  }
}
