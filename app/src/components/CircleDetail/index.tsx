'use client';

import { Confetti, ProgressRing } from '@/components/ui';
import { useSendTx } from '@/hooks/useSendTx';
import {
  circleDeepLink,
  CircleStatus,
  CircleView,
  formatAmount,
  getCircle,
  getRefundStates,
  getRoundContributions,
  periodLabel,
  ROSCA_ABI,
  ROSCA_ADDRESS,
  shortAddress,
  timeLeft,
} from '@/lib/circles';
import { haptic } from '@/lib/haptics';
import { askNotificationPermission } from '@/lib/notifications';
import { lookupProfiles, UserProfile } from '@/lib/usernames';
import {
  Button,
  LiveFeedback,
  Marble,
} from '@worldcoin/mini-apps-ui-kit-react';
import { MiniKit } from '@worldcoin/minikit-js';
import { Check, Crown, ShareIos, WarningTriangle } from 'iconoir-react';
import { useSession } from 'next-auth/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { encodeFunctionData, erc20Abi } from 'viem';

export const CircleDetail = ({ circleId }: { circleId: string }) => {
  const id = useMemo(() => BigInt(circleId), [circleId]);
  const { data: session } = useSession();
  const me = session?.user?.walletAddress?.toLowerCase();

  const [circle, setCircle] = useState<CircleView | null | undefined>(
    undefined,
  );
  const [paid, setPaid] = useState<Record<string, boolean>>({});
  const [refunded, setRefunded] = useState<Record<string, boolean>>({});
  const [profiles, setProfiles] = useState<Map<string, UserProfile>>(
    new Map(),
  );
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));

  const reload = useCallback(async () => {
    const view = await getCircle(id);
    setCircle(view);
    if (!view) return;
    if (view.status === CircleStatus.Active) {
      setPaid(
        Object.fromEntries(
          Object.entries(
            await getRoundContributions(id, view.currentRound, view.members),
          ).map(([k, v]) => [k.toLowerCase(), v]),
        ),
      );
    } else if (view.status === CircleStatus.Defaulted) {
      const [contribs, refunds] = await Promise.all([
        getRoundContributions(id, view.defaultRound, view.members),
        getRefundStates(id, view.members),
      ]);
      setPaid(
        Object.fromEntries(
          Object.entries(contribs).map(([k, v]) => [k.toLowerCase(), v]),
        ),
      );
      setRefunded(
        Object.fromEntries(
          Object.entries(refunds).map(([k, v]) => [k.toLowerCase(), v]),
        ),
      );
    }
    lookupProfiles(view.members).then(setProfiles).catch(console.error);
  }, [id]);

  useEffect(() => {
    reload().catch(console.error);
  }, [reload]);

  useEffect(() => {
    const t = setInterval(
      () => setNow(Math.floor(Date.now() / 1000)),
      30_000,
    );
    return () => clearInterval(t);
  }, []);

  const justJoined = useRef(false);
  const tx = useSendTx(() => {
    haptic('success');
    reload().catch(console.error);
    if (justJoined.current) {
      justJoined.current = false;
      // First value delivered — ask to enable contribution reminders.
      askNotificationPermission().catch(() => {});
    }
  });

  if (circle === undefined) {
    return (
      <div className="grid w-full gap-3">
        <div className="skeleton h-52 w-full" />
        <div className="skeleton h-14 w-full" />
        <div className="skeleton h-40 w-full" />
      </div>
    );
  }
  if (circle === null) {
    return (
      <div className="card mt-10 w-full p-8 text-center">
        <p className="text-3xl">🫥</p>
        <p className="mt-2 font-bold">Circle #{circleId} doesn&apos;t exist</p>
        <p className="mt-1 text-sm text-gray-500">
          Check the invite link and try again.
        </p>
      </div>
    );
  }

  const isMember = !!me && circle.members.some((m) => m.toLowerCase() === me);
  const isCreator = !!me && circle.creator.toLowerCase() === me;
  const iPaidThisRound = !!me && !!paid[me];
  const joinExpired = now > circle.joinDeadline;
  const roundExpired = circle.roundDeadline > 0 && now > circle.roundDeadline;
  const canJoin =
    !isMember && circle.status === CircleStatus.Open && !joinExpired;
  const myRefundClaimable =
    circle.status === CircleStatus.Defaulted &&
    !!me &&
    !!paid[me] &&
    !refunded[me];
  const isMyTurn = !!me && circle.currentRecipient?.toLowerCase() === me;

  const contributionStr = formatAmount(circle.contribution, circle.token);
  const potStr = formatAmount(circle.pot, circle.token);

  const shareInvite = async () => {
    haptic('tap');
    try {
      await MiniKit.share({
        title: 'Join my savings circle',
        text: `Savings circle on Circles: ${circle.maxMembers} people, ${contributionStr} ${circle.token.symbol} ${periodLabel(circle.periodDuration).toLowerCase()} — pot of ${potStr} ${circle.token.symbol} each round. ${circle.maxMembers - circle.members.length} spot${circle.maxMembers - circle.members.length === 1 ? '' : 's'} left.`,
        url: circleDeepLink(circle.id),
      });
    } catch {
      /* dismissed */
    }
  };

  const call = (functionName: string, args: unknown[] = [circle.id]) => {
    haptic('tap');
    return tx.send([
      {
        to: ROSCA_ADDRESS,
        data: encodeFunctionData({ abi: ROSCA_ABI, functionName, args }),
      },
    ]);
  };

  const contribute = () => {
    haptic('tap');
    return tx.send([
      {
        to: circle.token.address,
        data: encodeFunctionData({
          abi: erc20Abi,
          functionName: 'approve',
          args: [ROSCA_ADDRESS, circle.contribution],
        }),
      },
      {
        to: ROSCA_ADDRESS,
        data: encodeFunctionData({
          abi: ROSCA_ABI,
          functionName: 'contribute',
          args: [circle.id],
        }),
      },
    ]);
  };

  // ------- hero -------
  const heroIsPot = circle.status === CircleStatus.Active && isMyTurn;
  const heroProgress =
    circle.status === CircleStatus.Open
      ? circle.members.length / circle.maxMembers
      : circle.status === CircleStatus.Active
        ? circle.contributedCount / circle.maxMembers
        : 1;

  const heroLabel =
    circle.status === CircleStatus.Open
      ? `${circle.members.length}/${circle.maxMembers}`
      : circle.status === CircleStatus.Active
        ? `${circle.contributedCount}/${circle.maxMembers}`
        : circle.status === CircleStatus.Completed
          ? '✓'
          : '—';

  const heroSub =
    circle.status === CircleStatus.Open
      ? joinExpired
        ? 'join window expired'
        : `fills in ${timeLeft(circle.joinDeadline)}`
      : circle.status === CircleStatus.Active
        ? roundExpired
          ? 'round deadline passed'
          : `round ${circle.currentRound + 1}/${circle.maxMembers} · ${timeLeft(circle.roundDeadline)} left`
        : circle.status === CircleStatus.Completed
          ? 'every member got the pot'
          : circle.status === CircleStatus.Defaulted
            ? `broke at round ${circle.defaultRound + 1}`
            : 'cancelled — no funds were held';

  return (
    <div className="grid w-full gap-4 pb-8">
      {/* Hero */}
      <div
        className={`${heroIsPot ? 'gradient-pot' : 'gradient-hero'} fade-up relative overflow-hidden rounded-3xl p-5 text-white`}
      >
        {circle.status === CircleStatus.Completed && <Confetti />}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-white/80">
              {heroIsPot ? 'This pot is yours' : 'Pot each round'}
            </p>
            <p className="text-4xl font-extrabold tracking-tight">
              {potStr}
              <span className="ml-1.5 text-lg font-bold text-white/85">
                {circle.token.symbol}
              </span>
            </p>
            <p className="mt-1 text-[13px] font-medium text-white/85">
              {contributionStr} {circle.token.symbol}{' '}
              {periodLabel(circle.periodDuration).toLowerCase()} ·{' '}
              {circle.maxMembers} people
            </p>
            <p className="mt-3 inline-block rounded-full bg-white/15 px-3 py-1 text-[12px] font-bold backdrop-blur-sm">
              {heroSub}
            </p>
          </div>
          <ProgressRing
            progress={heroProgress}
            size={96}
            stroke={8}
            trackClass="text-white/20"
            barClass="text-white"
          >
            <span className="text-lg font-extrabold">{heroLabel}</span>
            <span className="text-[10px] font-semibold text-white/75">
              {circle.status === CircleStatus.Open ? 'joined' : 'paid'}
            </span>
          </ProgressRing>
        </div>
      </div>

      {/* Alerts */}
      {circle.status === CircleStatus.Defaulted && (
        <div className="fade-up-1 flex items-start gap-3 rounded-2xl bg-red-50 p-4">
          <WarningTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <p className="text-[13px] leading-relaxed text-red-700">
            A round was missed, so the circle stopped. Everyone who paid into
            round {circle.defaultRound + 1} can pull their money back below.
            Earlier rounds were already paid out and stay settled.
          </p>
        </div>
      )}

      {/* Actions */}
      <LiveFeedback
        label={{
          failed: 'Transaction failed',
          pending: 'Confirming…',
          success: 'Done',
        }}
        state={tx.state}
        className="w-full"
      >
        <div className="fade-up-1 grid gap-2">
          {canJoin && (
            <Button
              onClick={() => {
                justJoined.current = true;
                return call('join');
              }}
              disabled={tx.busy}
              size="lg"
              variant="primary"
              className="press w-full"
            >
              Join — {contributionStr} {circle.token.symbol}{' '}
              {periodLabel(circle.periodDuration).toLowerCase()}
            </Button>
          )}

          {circle.status === CircleStatus.Active &&
            isMember &&
            !iPaidThisRound &&
            !roundExpired && (
              <Button
                onClick={contribute}
                disabled={tx.busy}
                size="lg"
                variant="primary"
                className="press w-full"
              >
                Contribute {contributionStr} {circle.token.symbol}
              </Button>
            )}

          {circle.status === CircleStatus.Active &&
            isMember &&
            iPaidThisRound &&
            !roundExpired && (
              <div className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-50 py-3.5 text-[14px] font-bold text-emerald-700">
                <Check className="h-5 w-5" /> Paid for round{' '}
                {circle.currentRound + 1}
              </div>
            )}

          {circle.status === CircleStatus.Active && roundExpired && (
            <Button
              onClick={() => call('markDefaulted')}
              disabled={tx.busy}
              size="lg"
              variant="secondary"
              className="press w-full"
            >
              Mark defaulted — unlock refunds
            </Button>
          )}

          {myRefundClaimable && (
            <Button
              onClick={() => call('claimRefund')}
              disabled={tx.busy}
              size="lg"
              variant="primary"
              className="press w-full"
            >
              Claim refund — {contributionStr} {circle.token.symbol}
            </Button>
          )}

          {circle.status === CircleStatus.Open && !joinExpired && (
            <Button
              onClick={shareInvite}
              size="lg"
              variant={canJoin ? 'secondary' : 'primary'}
              className="press w-full"
            >
              <span className="flex items-center justify-center gap-2">
                <ShareIos className="h-5 w-5" /> Invite friends
              </span>
            </Button>
          )}

          {circle.status === CircleStatus.Open && isMember && !isCreator && (
            <Button
              onClick={() => call('leave')}
              disabled={tx.busy}
              size="lg"
              variant="tertiary"
              className="press w-full"
            >
              Leave circle
            </Button>
          )}

          {circle.status === CircleStatus.Open &&
            (isCreator || joinExpired) && (
              <Button
                onClick={() => call('cancel')}
                disabled={tx.busy}
                size="lg"
                variant="tertiary"
                className="press w-full"
              >
                Cancel circle
              </Button>
            )}
        </div>
      </LiveFeedback>

      {/* Payout order */}
      <div className="fade-up-2 grid gap-2">
        <p className="px-1 text-[13px] font-bold uppercase tracking-wide text-gray-400">
          Payout order
        </p>
        <div className="card overflow-hidden">
          {circle.members.map((addr, i) => {
            const lower = addr.toLowerCase();
            const profile = profiles.get(lower);
            const payoutRound = i === 0 ? circle.maxMembers : i; // creator last
            const isRecipient =
              circle.status === CircleStatus.Active &&
              circle.currentRecipient?.toLowerCase() === lower;
            const received =
              circle.status === CircleStatus.Completed ||
              (circle.status === CircleStatus.Active &&
                payoutRound <= circle.currentRound) ||
              (circle.status === CircleStatus.Defaulted &&
                payoutRound <= circle.defaultRound);

            return (
              <div
                key={addr}
                className={`flex items-center gap-3 px-4 py-3 ${
                  i > 0 ? 'border-t border-gray-100' : ''
                } ${isRecipient ? 'bg-amber-50/70' : ''}`}
              >
                <div className="relative">
                  <Marble
                    src={profile?.profilePictureUrl}
                    className="w-10"
                  />
                  <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-gray-900 text-[10px] font-bold text-white ring-2 ring-white">
                    {payoutRound}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold capitalize">
                    {profile?.username ?? shortAddress(addr)}
                    {lower === me && (
                      <span className="text-gray-400"> · you</span>
                    )}
                  </p>
                  <p className="flex items-center gap-1 text-[12px] text-gray-500">
                    {i === 0 && <Crown className="h-3 w-3 text-amber-500" />}
                    {i === 0 ? 'creator · collects last' : `round ${payoutRound}`}
                  </p>
                </div>

                {circle.status === CircleStatus.Active &&
                  (isRecipient ? (
                    <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800">
                      GETS POT
                    </span>
                  ) : paid[lower] ? (
                    <Check className="h-5 w-5 text-emerald-500" />
                  ) : (
                    <span className="text-[11px] font-semibold text-gray-300">
                      pending
                    </span>
                  ))}
                {circle.status === CircleStatus.Defaulted &&
                  (paid[lower] ? (
                    <span
                      className={`text-[11px] font-bold ${refunded[lower] ? 'text-gray-400' : 'text-emerald-600'}`}
                    >
                      {refunded[lower] ? 'refunded' : 'refund due'}
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold text-red-500">
                      missed
                    </span>
                  ))}
                {received &&
                  circle.status !== CircleStatus.Active &&
                  circle.status !== CircleStatus.Defaulted && (
                    <span className="text-[11px] font-bold text-emerald-600">
                      paid out
                    </span>
                  )}
              </div>
            );
          })}

          {circle.status === CircleStatus.Open &&
            Array.from({
              length: circle.maxMembers - circle.members.length,
            }).map((_, i) => (
              <div
                key={`spot-${i}`}
                className="flex items-center gap-3 border-t border-dashed border-gray-200 px-4 py-3"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-dashed border-gray-200 text-gray-300">
                  ?
                </div>
                <p className="text-[13px] font-medium text-gray-400">
                  Open spot — invite someone you trust
                </p>
              </div>
            ))}
        </div>
      </div>

      {/* Trust note */}
      <p className="fade-up-3 px-1 text-[12px] leading-relaxed text-gray-400">
        Funds are held by an escrow contract with no admin keys. Each round
        pays out automatically the moment the last member contributes. If a
        round is missed, everyone who paid pulls their money back — nothing
        can be stranded.
      </p>
    </div>
  );
};
