import {
  CircleStatus,
  getCircle,
  getRoundContributions,
  publicClient,
  ROSCA_ABI,
  ROSCA_ADDRESS,
  type CircleView,
} from '@/lib/circles';
import { NextRequest, NextResponse } from 'next/server';
import { formatUnits } from 'viem';

/**
 * Daily contribution-reminder cron (triggered by Vercel Cron).
 *
 * For every Active circle whose current round deadline is within the next
 * 48 hours, notify members who have not yet contributed. Users who joined a
 * circle are asked for the `notifications` permission in-app; the Dev Portal
 * silently drops sends to users who never opted in.
 *
 * Grouping: one notification per user per run (portal cap is 1/day).
 * A user with exactly one due circle gets a deep link to it; a user with
 * several gets a generic message pointing at /home.
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const PORTAL_URL =
  'https://developer.world.org/api/v2/minikit/send-notification';
const REMINDER_WINDOW_S = 48 * 3600;
const BATCH = 1000; // portal max wallet_addresses per call

interface DueCircle {
  id: string;
  symbol: string;
  amount: string;
  hoursLeft: number;
}

function minPath(path: string): string {
  const appId = process.env.NEXT_PUBLIC_APP_ID ?? '';
  return `worldapp://mini-app?app_id=${appId}&path=${encodeURIComponent(path)}`;
}

async function sendBatch(
  walletAddresses: string[],
  title: string,
  message: string,
  path: string,
): Promise<{ sent: number; dropped: number }> {
  const apiKey = process.env.DEV_PORTAL_API_KEY;
  const appId = process.env.NEXT_PUBLIC_APP_ID;
  let sent = 0;
  let dropped = 0;
  for (let i = 0; i < walletAddresses.length; i += BATCH) {
    const res = await fetch(PORTAL_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        app_id: appId,
        wallet_addresses: walletAddresses.slice(i, i + BATCH),
        title,
        message,
        mini_app_path: minPath(path),
      }),
    });
    if (!res.ok) {
      console.error('send-notification failed', res.status, await res.text());
      dropped += Math.min(BATCH, walletAddresses.length - i);
      continue;
    }
    const body = (await res.json()) as {
      result?: { sent: boolean }[];
    };
    for (const r of body.result ?? []) {
      if (r.sent) sent += 1;
      else dropped += 1;
    }
  }
  return { sent, dropped };
}

export async function GET(request: NextRequest) {
  if (
    request.headers.get('authorization') !==
    `Bearer ${process.env.CRON_SECRET}`
  ) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (!process.env.DEV_PORTAL_API_KEY) {
    return NextResponse.json(
      { error: 'DEV_PORTAL_API_KEY not configured' },
      { status: 500 },
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const nextId = (await publicClient.readContract({
    address: ROSCA_ADDRESS,
    abi: ROSCA_ABI,
    functionName: 'nextCircleId',
  })) as bigint;

  // Load all circles in small chunks to stay friendly with the public RPC.
  const ids = Array.from({ length: Number(nextId) - 1 }, (_, i) =>
    BigInt(i + 1),
  );
  const circles: CircleView[] = [];
  for (let i = 0; i < ids.length; i += 10) {
    const chunk = await Promise.all(ids.slice(i, i + 10).map(getCircle));
    for (const c of chunk) if (c) circles.push(c);
  }

  // Collect due contributions per member.
  const due = new Map<string, DueCircle[]>();
  for (const c of circles) {
    if (c.status !== CircleStatus.Active) continue;
    const secondsLeft = c.roundDeadline - now;
    if (secondsLeft <= 0 || secondsLeft > REMINDER_WINDOW_S) continue;
    const paid = await getRoundContributions(c.id, c.currentRound, c.members);
    for (const m of c.members) {
      if (paid[m]) continue;
      const list = due.get(m) ?? [];
      list.push({
        id: c.id.toString(),
        symbol: c.token.symbol,
        amount: formatUnits(c.contribution, c.token.decimals),
        hoursLeft: Math.max(1, Math.floor(secondsLeft / 3600)),
      });
      due.set(m, list);
    }
  }

  // Group: per-circle batches for single-circle users, generic for multis.
  const perCircle = new Map<string, { wallets: string[]; c: DueCircle }>();
  const multi: string[] = [];
  for (const [wallet, list] of due) {
    if (list.length === 1) {
      const c = list[0];
      const g = perCircle.get(c.id) ?? { wallets: [], c };
      g.wallets.push(wallet);
      perCircle.set(c.id, g);
    } else {
      multi.push(wallet);
    }
  }

  let sent = 0;
  let dropped = 0;
  for (const { wallets, c } of perCircle.values()) {
    const r = await sendBatch(
      wallets,
      '⏰ Circle payment due',
      `${'${username}'}, your ${c.amount} ${c.symbol} contribution is due in ${c.hoursLeft}h. Pay now to keep your circle on track.`,
      `/circle/${c.id}`,
    );
    sent += r.sent;
    dropped += r.dropped;
  }
  if (multi.length > 0) {
    const r = await sendBatch(
      multi,
      '⏰ Circle payments due',
      `${'${username}'}, you have contributions due in more than one circle. Open Circles to pay before the deadlines.`,
      '/home',
    );
    sent += r.sent;
    dropped += r.dropped;
  }

  return NextResponse.json({
    circlesScanned: circles.length,
    usersDue: due.size,
    sent,
    dropped,
  });
}
