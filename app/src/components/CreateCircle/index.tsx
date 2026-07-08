'use client';

import { useSendTx } from '@/hooks/useSendTx';
import {
  circleDeepLink,
  getLatestCircleIdOf,
  ROSCA_ABI,
  ROSCA_ADDRESS,
  TOKENS,
} from '@/lib/circles';
import { haptic } from '@/lib/haptics';
import { askNotificationPermission } from '@/lib/notifications';
import { Button, LiveFeedback } from '@worldcoin/mini-apps-ui-kit-react';
import { MiniKit } from '@worldcoin/minikit-js';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { encodeFunctionData, parseUnits } from 'viem';

const PERIODS = [
  { label: 'Weekly', seconds: 7 * 86400 },
  { label: '2 weeks', seconds: 14 * 86400 },
  { label: 'Monthly', seconds: 30 * 86400 },
] as const;

const AMOUNT_CHIPS = ['1', '5', '10', '25', '50'];
const JOIN_WINDOW_SECONDS = 7 * 86400;

const Segmented = <T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
}) => (
  <div className="flex gap-1 rounded-2xl bg-gray-100 p-1">
    {options.map((opt) => (
      <button
        key={opt}
        type="button"
        onClick={() => {
          haptic('select');
          onChange(opt);
        }}
        className={`press flex-1 rounded-xl py-2.5 text-[14px] font-bold transition-colors ${
          opt === value
            ? 'bg-white text-gray-900 shadow-sm'
            : 'text-gray-500'
        }`}
      >
        {opt}
      </button>
    ))}
  </div>
);

export const CreateCircle = () => {
  const router = useRouter();
  const { data: session } = useSession();
  const [tokenIdx, setTokenIdx] = useState(0);
  const [amount, setAmount] = useState('10');
  const [membersCount, setMembersCount] = useState(5);
  const [periodIdx, setPeriodIdx] = useState(0);

  const token = TOKENS[tokenIdx];
  const amountValid = (() => {
    if (!amount) return false;
    try {
      return parseUnits(amount, token.decimals) > BigInt(0);
    } catch {
      return false;
    }
  })();

  const { state, send, busy } = useSendTx(async () => {
    haptic('success');
    // First value delivered — ask to enable contribution reminders.
    askNotificationPermission().catch(() => {});
    const me = session?.user?.walletAddress as `0x${string}` | undefined;
    let target = '/home';
    if (me) {
      const id = await getLatestCircleIdOf(me);
      if (id !== null) {
        target = `/circle/${id.toString()}`;
        try {
          await MiniKit.share({
            title: 'Join my savings circle',
            text: `I started a savings circle on Circles — ${membersCount} people, ${amount} ${token.symbol} ${PERIODS[periodIdx].label.toLowerCase()}. Everyone takes home a full pot once. Join before it fills up:`,
            url: circleDeepLink(id),
          });
        } catch {
          /* dismissed */
        }
      }
    }
    router.push(target);
  });

  const onCreate = async () => {
    if (!amountValid) return;
    haptic('tap');
    const contribution = parseUnits(amount, token.decimals);
    await send([
      {
        to: ROSCA_ADDRESS,
        data: encodeFunctionData({
          abi: ROSCA_ABI,
          functionName: 'createCircle',
          args: [
            token.address,
            contribution,
            membersCount,
            PERIODS[periodIdx].seconds,
            JOIN_WINDOW_SECONDS,
          ],
        }),
      },
    ]);
  };

  const pot = amountValid
    ? (Number.parseFloat(amount) * membersCount).toLocaleString(undefined, {
        maximumFractionDigits: 4,
      })
    : '—';

  return (
    <div className="grid w-full gap-5 pb-8">
      {/* Live preview */}
      <div className="gradient-hero fade-up rounded-3xl p-5 text-white">
        <p className="text-[13px] font-semibold text-white/80">
          Each member takes home
        </p>
        <p className="text-4xl font-extrabold tracking-tight">
          {pot}
          <span className="ml-1.5 text-lg font-bold text-white/85">
            {token.symbol}
          </span>
        </p>
        <p className="mt-1 text-[13px] font-medium text-white/85">
          {amountValid ? amount : '—'} {token.symbol}{' '}
          {PERIODS[periodIdx].label.toLowerCase()} × {membersCount} members ·
          runs {membersCount} rounds
        </p>
      </div>

      {/* Token */}
      <div className="fade-up-1 grid gap-2">
        <p className="px-1 text-[13px] font-bold uppercase tracking-wide text-gray-400">
          Token
        </p>
        <Segmented
          options={TOKENS.map((t) => t.symbol) as unknown as readonly string[]}
          value={token.symbol}
          onChange={(sym) =>
            setTokenIdx(TOKENS.findIndex((t) => t.symbol === sym))
          }
        />
      </div>

      {/* Amount */}
      <div className="fade-up-1 grid gap-2">
        <p className="px-1 text-[13px] font-bold uppercase tracking-wide text-gray-400">
          Contribution per round
        </p>
        <div className="card flex items-center gap-2 p-2 pl-4">
          <input
            inputMode="decimal"
            placeholder="0"
            value={amount}
            onChange={(e) =>
              setAmount(e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''))
            }
            className="min-w-0 flex-1 bg-transparent text-2xl font-extrabold outline-none placeholder:text-gray-300"
          />
          <span className="pr-2 text-[14px] font-bold text-gray-400">
            {token.symbol}
          </span>
        </div>
        <div className="flex gap-2">
          {AMOUNT_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => {
                haptic('select');
                setAmount(chip);
              }}
              className={`press flex-1 rounded-xl border py-2 text-[13px] font-bold ${
                amount === chip
                  ? 'border-gray-900 bg-gray-900 text-white'
                  : 'border-gray-200 bg-white text-gray-600'
              }`}
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      {/* Members */}
      <div className="fade-up-2 grid gap-2">
        <p className="px-1 text-[13px] font-bold uppercase tracking-wide text-gray-400">
          Members <span className="normal-case">(= rounds)</span>
        </p>
        <div className="card flex items-center justify-between p-2">
          <button
            type="button"
            onClick={() => {
              haptic('select');
              setMembersCount(Math.max(3, membersCount - 1));
            }}
            className="press h-11 w-11 rounded-xl bg-gray-100 text-xl font-bold text-gray-700"
          >
            −
          </button>
          <div className="text-center">
            <p className="text-2xl font-extrabold">{membersCount}</p>
            <p className="text-[11px] font-semibold text-gray-400">
              people · 3–20
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              haptic('select');
              setMembersCount(Math.min(20, membersCount + 1));
            }}
            className="press h-11 w-11 rounded-xl bg-gray-100 text-xl font-bold text-gray-700"
          >
            +
          </button>
        </div>
      </div>

      {/* Cadence */}
      <div className="fade-up-2 grid gap-2">
        <p className="px-1 text-[13px] font-bold uppercase tracking-wide text-gray-400">
          Round length
        </p>
        <Segmented
          options={PERIODS.map((p) => p.label) as unknown as readonly string[]}
          value={PERIODS[periodIdx].label}
          onChange={(label) =>
            setPeriodIdx(PERIODS.findIndex((p) => p.label === label))
          }
        />
      </div>

      <div className="fade-up-3 rounded-2xl bg-gray-50 p-4 text-[13px] leading-relaxed text-gray-600">
        You&apos;ll be member #1 and receive the <b>final</b> pot — the
        creator carries the risk, not the friends you invite. The circle
        starts automatically the moment the last spot fills (7-day join
        window).
      </div>

      <LiveFeedback
        label={{
          failed: 'Failed to create circle',
          pending: 'Creating circle…',
          success: 'Circle created',
        }}
        state={state}
        className="w-full"
      >
        <Button
          onClick={onCreate}
          disabled={!amountValid || busy}
          size="lg"
          variant="primary"
          className="press w-full"
        >
          Create circle
        </Button>
      </LiveFeedback>
    </div>
  );
};
