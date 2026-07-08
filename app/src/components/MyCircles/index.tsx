'use client';

import { AvatarStack } from '@/components/ui';
import {
  CircleStatus,
  CircleView,
  formatAmount,
  getCirclesOf,
  periodLabel,
  STATUS_LABEL,
  timeLeft,
} from '@/lib/circles';
import { haptic } from '@/lib/haptics';
import { lookupProfiles, UserProfile } from '@/lib/usernames';
import { Button } from '@worldcoin/mini-apps-ui-kit-react';
import { ArrowRight, Group, Lock, RefreshDouble } from 'iconoir-react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

const STATUS_STYLE: Record<CircleStatus, string> = {
  [CircleStatus.None]: 'bg-gray-100 text-gray-600',
  [CircleStatus.Open]: 'bg-blue-50 text-blue-700',
  [CircleStatus.Active]: 'bg-emerald-50 text-emerald-700',
  [CircleStatus.Completed]: 'bg-gray-100 text-gray-700',
  [CircleStatus.Cancelled]: 'bg-gray-100 text-gray-500',
  [CircleStatus.Defaulted]: 'bg-red-50 text-red-700',
};

const CircleCard = ({
  circle,
  me,
  profiles,
  delay,
}: {
  circle: CircleView;
  me?: string;
  profiles: Map<string, UserProfile>;
  delay: 0 | 1 | 2 | 3;
}) => {
  const amountStr = formatAmount(circle.contribution, circle.token);
  const potStr = formatAmount(circle.pot, circle.token);
  const isMyTurn = !!me && circle.currentRecipient?.toLowerCase() === me;

  let subtitle: string;
  let progress = 0;
  switch (circle.status) {
    case CircleStatus.Open:
      subtitle = `${circle.members.length}/${circle.maxMembers} joined · fills in ${timeLeft(circle.joinDeadline)}`;
      progress = circle.members.length / circle.maxMembers;
      break;
    case CircleStatus.Active:
      subtitle = isMyTurn
        ? `your payout round — ${potStr} ${circle.token.symbol} incoming`
        : `round ${circle.currentRound + 1}/${circle.maxMembers} · ${timeLeft(circle.roundDeadline)} left`;
      progress = circle.contributedCount / circle.maxMembers;
      break;
    case CircleStatus.Defaulted:
      subtitle = 'circle broke — refunds available';
      break;
    case CircleStatus.Completed:
      subtitle = 'all rounds settled 🎉';
      progress = 1;
      break;
    default:
      subtitle = 'never started — no funds were held';
  }

  const avatarUrls = circle.members
    .slice(0, 5)
    .map((m) => profiles.get(m.toLowerCase())?.profilePictureUrl);

  return (
    <Link
      href={`/circle/${circle.id.toString()}`}
      onClick={() => haptic('tap')}
      className={`card press fade-up-${delay} block p-4`}
    >
      <div className="flex items-center justify-between">
        <p className="text-[17px] font-bold">
          {amountStr} {circle.token.symbol}
          <span className="ml-1.5 font-medium text-gray-400">
            {periodLabel(circle.periodDuration).toLowerCase()}
          </span>
        </p>
        <span
          className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
            isMyTurn && circle.status === CircleStatus.Active
              ? 'bg-amber-100 text-amber-800'
              : STATUS_STYLE[circle.status]
          }`}
        >
          {isMyTurn && circle.status === CircleStatus.Active
            ? 'YOUR TURN'
            : STATUS_LABEL[circle.status]}
        </span>
      </div>

      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-[13px] text-gray-500">
          {subtitle}
        </p>
        <AvatarStack
          urls={avatarUrls}
          total={circle.members.length}
          size={24}
        />
      </div>

      {(circle.status === CircleStatus.Open ||
        circle.status === CircleStatus.Active) && (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
          <div
            className={`h-full rounded-full ${
              circle.status === CircleStatus.Open
                ? 'bg-blue-500'
                : 'bg-emerald-500'
            }`}
            style={{
              width: `${Math.round(progress * 100)}%`,
              transition: 'width .5s ease',
            }}
          />
        </div>
      )}
    </Link>
  );
};

const HowItWorks = () => (
  <div className="card fade-up-1 grid gap-4 p-5">
    <p className="text-[15px] font-bold">How a circle works</p>
    {[
      {
        icon: <Group className="h-5 w-5" />,
        title: 'Gather your people',
        text: '3–20 verified humans. Friends, family, coworkers — the people you already save with.',
      },
      {
        icon: <RefreshDouble className="h-5 w-5" />,
        title: 'Everyone pays in, every round',
        text: 'Same amount each round. Each round, one member takes home the entire pot.',
      },
      {
        icon: <Lock className="h-5 w-5" />,
        title: 'The contract keeps it honest',
        text: 'Funds sit in escrow with no admin keys. Payouts fire automatically. If a round breaks, everyone who paid gets refunded.',
      },
    ].map((s, i) => (
      <div key={i} className="flex items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
          {s.icon}
        </div>
        <div>
          <p className="text-[14px] font-semibold">{s.title}</p>
          <p className="text-[13px] leading-relaxed text-gray-500">{s.text}</p>
        </div>
      </div>
    ))}
  </div>
);

export const MyCircles = () => {
  const { data: session, status } = useSession();
  const me = session?.user?.walletAddress?.toLowerCase();
  const [circles, setCircles] = useState<CircleView[] | undefined>(undefined);
  const [profiles, setProfiles] = useState<Map<string, UserProfile>>(
    new Map(),
  );

  useEffect(() => {
    if (!me) {
      if (status !== 'loading') setCircles([]);
      return;
    }
    getCirclesOf(me as `0x${string}`)
      .then((views) => {
        setCircles(views);
        const addrs = [...new Set(views.flatMap((v) => v.members))];
        lookupProfiles(addrs).then(setProfiles).catch(console.error);
      })
      .catch((err) => {
        console.error(err);
        setCircles([]);
      });
  }, [me, status]);

  const stats = useMemo(() => {
    if (!circles) return null;
    const active = circles.filter((c) => c.status === CircleStatus.Active);
    const perRound = new Map<
      string,
      { amount: bigint; token: CircleView['token'] }
    >();
    let nextPayout: CircleView | null = null;
    for (const c of active) {
      const cur = perRound.get(c.token.symbol);
      perRound.set(c.token.symbol, {
        amount: (cur?.amount ?? BigInt(0)) + c.contribution,
        token: c.token,
      });
      if (
        !!me &&
        c.currentRecipient?.toLowerCase() === me &&
        (!nextPayout || c.roundDeadline < nextPayout.roundDeadline)
      ) {
        nextPayout = c;
      }
    }
    return { activeCount: active.length, perRound, nextPayout };
  }, [circles, me]);

  if (circles === undefined) {
    return (
      <div className="grid w-full gap-3">
        <div className="skeleton h-36 w-full" />
        <div className="skeleton h-24 w-full" />
        <div className="skeleton h-24 w-full" />
      </div>
    );
  }

  const current = circles.filter(
    (c) =>
      c.status === CircleStatus.Active ||
      c.status === CircleStatus.Open ||
      c.status === CircleStatus.Defaulted,
  );
  const past = circles.filter(
    (c) =>
      c.status === CircleStatus.Completed ||
      c.status === CircleStatus.Cancelled,
  );

  return (
    <div className="grid w-full gap-5 pb-6">
      {/* Hero */}
      <div className="gradient-hero fade-up relative overflow-hidden rounded-3xl p-5 text-white">
        {stats && stats.activeCount > 0 ? (
          <>
            <p className="text-[13px] font-medium text-white/75">
              You&apos;re saving in {stats.activeCount} active circle
              {stats.activeCount === 1 ? '' : 's'}
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
              {[...stats.perRound.values()].map(({ amount, token }) => (
                <p key={token.symbol} className="text-3xl font-extrabold">
                  {formatAmount(amount, token)}
                  <span className="ml-1 text-base font-bold text-white/80">
                    {token.symbol}
                  </span>
                </p>
              ))}
              <span className="text-[13px] font-medium text-white/75">
                per round
              </span>
            </div>
            {stats.nextPayout && (
              <div className="mt-4 flex items-center justify-between rounded-2xl bg-white/15 px-4 py-3 backdrop-blur-sm">
                <div>
                  <p className="text-[12px] font-semibold text-white/80">
                    Next payout — yours
                  </p>
                  <p className="text-lg font-extrabold">
                    {formatAmount(
                      stats.nextPayout.pot,
                      stats.nextPayout.token,
                    )}{' '}
                    {stats.nextPayout.token.symbol}
                  </p>
                </div>
                <p className="text-[13px] font-bold text-white/90">
                  ~{timeLeft(stats.nextPayout.roundDeadline)}
                </p>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="text-2xl font-extrabold leading-snug">
              Save together,
              <br />
              win together.
            </p>
            <p className="mt-2 max-w-[30ch] text-[14px] leading-relaxed text-white/85">
              The savings circles your family already trusts — tandas, susus,
              chamas — now with real escrow and verified humans only.
            </p>
          </>
        )}
      </div>

      <Link href="/create" onClick={() => haptic('tap')} className="fade-up-1">
        <Button size="lg" variant="primary" className="press w-full">
          <span className="flex items-center justify-center gap-2">
            Start a circle <ArrowRight className="h-5 w-5" />
          </span>
        </Button>
      </Link>

      {current.length === 0 && <HowItWorks />}

      {current.length > 0 && (
        <div className="grid gap-3">
          <p className="px-1 text-[13px] font-bold uppercase tracking-wide text-gray-400">
            Your circles
          </p>
          {current.map((c, i) => (
            <CircleCard
              key={c.id.toString()}
              circle={c}
              me={me}
              profiles={profiles}
              delay={Math.min(i + 1, 3) as 1 | 2 | 3}
            />
          ))}
        </div>
      )}

      {past.length > 0 && (
        <div className="grid gap-3">
          <p className="px-1 text-[13px] font-bold uppercase tracking-wide text-gray-400">
            History
          </p>
          {past.map((c) => (
            <CircleCard
              key={c.id.toString()}
              circle={c}
              me={me}
              profiles={profiles}
              delay={3}
            />
          ))}
        </div>
      )}
    </div>
  );
};
