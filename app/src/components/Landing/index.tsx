'use client';

import { AuthButton } from '@/components/AuthButton';
import { useMiniKit } from '@worldcoin/minikit-js/minikit-provider';
import {
  Check,
  Group,
  Lock,
  RefreshDouble,
  ShieldCheck,
} from 'iconoir-react';

const appDeepLink = () =>
  `https://world.org/mini-app?app_id=${process.env.NEXT_PUBLIC_APP_ID ?? ''}`;

const Logo = ({ size = 44 }: { size?: number }) => (
  <div
    className="relative rounded-full"
    style={{ width: size, height: size }}
    aria-hidden
  >
    <div className="absolute inset-0 rounded-full border-[3px] border-emerald-400" />
    <div className="absolute inset-[22%] rounded-full border-[3px] border-amber-400" />
    <div className="absolute inset-[44%] rounded-full bg-white" />
  </div>
);

export const Landing = () => {
  const { isInstalled } = useMiniKit();

  return (
    <div className="gradient-night min-h-dvh text-white">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-6 pb-10 pt-14">
        {/* Brand */}
        <div className="fade-up flex items-center gap-3">
          <Logo />
          <div>
            <p className="text-xl font-extrabold tracking-tight">Circles</p>
            <p className="text-[12px] font-medium text-white/50">
              savings circles for verified humans
            </p>
          </div>
        </div>

        {/* Hero */}
        <h1 className="fade-up-1 mt-10 text-[32px] font-extrabold leading-[1.15] tracking-tight">
          Save together.
          <br />
          <span className="text-emerald-400">Everyone</span> takes home the
          pot.
        </h1>
        <p className="fade-up-1 mt-4 max-w-[36ch] text-[15px] leading-relaxed text-white/70">
          Tandas, susus, chamas, arisan — a billion people already save in
          rotating circles. Circles puts yours in escrow no one can touch,
          with every seat held by a real, World ID-verified human.
        </p>

        {/* CTA */}
        <div className="fade-up-2 mt-8">
          {isInstalled ? (
            <AuthButton />
          ) : (
            <a
              href={appDeepLink()}
              className="press flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-4 text-[16px] font-extrabold text-gray-950"
            >
              Open in World App
            </a>
          )}
          <p className="mt-3 text-center text-[12px] text-white/40">
            Free to use · gas-free for verified humans · no custodian
          </p>
        </div>

        {/* How it works */}
        <div className="fade-up-3 mt-12 grid gap-3">
          {[
            {
              icon: <Group className="h-5 w-5" />,
              title: 'Gather 3–20 people you trust',
              text: 'Invite from your contacts. Every member is a unique verified human — no bots, no double seats.',
            },
            {
              icon: <RefreshDouble className="h-5 w-5" />,
              title: 'Everyone pays in each round',
              text: 'Same amount, weekly or monthly. Each round one member takes the entire pot — rotating until everyone has won once.',
            },
            {
              icon: <Lock className="h-5 w-5" />,
              title: 'Escrow no one can run away with',
              text: 'No admin keys. Payouts fire automatically. If a round breaks, everyone who paid is refunded — enforced by code, not promises.',
            },
          ].map((f, i) => (
            <div
              key={i}
              className="flex items-start gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4"
            >
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                {f.icon}
              </div>
              <div>
                <p className="text-[15px] font-bold">{f.title}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-white/60">
                  {f.text}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Trust strip */}
        <div className="mt-10 grid gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] p-5">
          <p className="flex items-center gap-2 text-[13px] font-bold">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Built like it holds your money — because it does
          </p>
          {[
            'Immutable escrow: no owner, no upgrade keys, no pause switch',
            'Pot pays out atomically the instant the last member contributes',
            'Solvency proven with fuzzing + invariant testing (30/30 tests)',
            'Creator collects last — organizers carry the risk, not you',
          ].map((line) => (
            <p
              key={line}
              className="flex items-start gap-2 text-[13px] leading-relaxed text-white/60"
            >
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              {line}
            </p>
          ))}
        </div>

        <p className="mt-10 text-center text-[11px] text-white/30">
          Circles runs on World Chain. Not investment advice — a savings
          coordination tool. © {new Date().getFullYear()} Circles
        </p>
      </div>
    </div>
  );
};
