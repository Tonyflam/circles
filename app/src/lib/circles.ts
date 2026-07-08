import RoscaCirclesAbi from '@/abi/RoscaCircles.json';
import {
  createPublicClient,
  formatUnits,
  http,
  type Abi,
  type Address,
} from 'viem';
import { worldchain } from 'viem/chains';

/**
 * Circles data layer — read-side helpers for the RoscaCircles escrow.
 * All reads go through viem multicall against World Chain mainnet.
 */

export const ROSCA_ABI = RoscaCirclesAbi as Abi;

export const ROSCA_ADDRESS = (process.env.NEXT_PUBLIC_ROSCA_ADDRESS ??
  '0x0000000000000000000000000000000000000000') as Address;

const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL ??
  'https://worldchain-mainnet.g.alchemy.com/public';

export const publicClient = createPublicClient({
  chain: worldchain,
  transport: http(RPC_URL),
});

// ---------------------------------------------------------------------------
// Tokens (World Chain mainnet)
// ---------------------------------------------------------------------------

export interface TokenInfo {
  symbol: string;
  address: Address;
  decimals: number;
}

export const TOKENS: TokenInfo[] = [
  {
    symbol: 'WLD',
    address: '0x2cFc85d8E48F8EAB294be644d9E25C3030863003',
    decimals: 18,
  },
  {
    symbol: 'USDC',
    address: '0x79A02482A880bCE3F13e09Da970dC34db4CD24d1',
    decimals: 6,
  },
];

export function tokenByAddress(address: string): TokenInfo | undefined {
  return TOKENS.find(
    (t) => t.address.toLowerCase() === address.toLowerCase(),
  );
}

// ---------------------------------------------------------------------------
// Types mirroring the contract
// ---------------------------------------------------------------------------

export enum CircleStatus {
  None = 0,
  Open = 1,
  Active = 2,
  Completed = 3,
  Cancelled = 4,
  Defaulted = 5,
}

export const STATUS_LABEL: Record<CircleStatus, string> = {
  [CircleStatus.None]: 'Unknown',
  [CircleStatus.Open]: 'Filling up',
  [CircleStatus.Active]: 'Active',
  [CircleStatus.Completed]: 'Completed',
  [CircleStatus.Cancelled]: 'Cancelled',
  [CircleStatus.Defaulted]: 'Defaulted',
};

export interface CircleView {
  id: bigint;
  creator: Address;
  token: TokenInfo;
  contribution: bigint;
  maxMembers: number;
  currentRound: number;
  defaultRound: number;
  status: CircleStatus;
  periodDuration: number;
  contributedCount: number;
  startTime: number;
  joinDeadline: number;
  members: Address[];
  pot: bigint;
  /** Unix seconds; 0 when the circle has not started. */
  roundDeadline: number;
  /** Recipient of the current round (active circles only). */
  currentRecipient?: Address;
}

// Tuple layout returned by the auto-generated `circles(uint256)` getter.
type CircleTuple = readonly [
  Address, // creator
  bigint, // contribution (uint96)
  Address, // token
  number, // startTime (uint40) — viem returns number for <= uint48
  number, // joinDeadline (uint40)
  number, // maxMembers (uint8)
  number, // currentRound (uint8)
  number, // defaultRound (uint8)
  number, // status (enum uint8)
  number, // periodDuration (uint32)
  number, // contributedCount (uint16)
];

function toCircleView(
  id: bigint,
  raw: CircleTuple,
  members: readonly Address[],
): CircleView | null {
  const status = Number(raw[8]) as CircleStatus;
  if (status === CircleStatus.None) return null;

  const token = tokenByAddress(raw[2]) ?? {
    symbol: '???',
    address: raw[2],
    decimals: 18,
  };
  const startTime = Number(raw[3]);
  const currentRound = Number(raw[6]);
  const maxMembers = Number(raw[5]);
  const periodDuration = Number(raw[9]);
  const contribution = BigInt(raw[1]);

  const roundDeadline =
    startTime === 0 ? 0 : startTime + (currentRound + 1) * periodDuration;

  return {
    id,
    creator: raw[0],
    token,
    contribution,
    maxMembers,
    currentRound,
    defaultRound: Number(raw[7]),
    status,
    periodDuration,
    contributedCount: Number(raw[10]),
    startTime,
    joinDeadline: Number(raw[4]),
    members: [...members],
    pot: contribution * BigInt(maxMembers),
    roundDeadline,
    currentRecipient:
      status === CircleStatus.Active && members.length === maxMembers
        ? members[(currentRound + 1) % maxMembers]
        : undefined,
  };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function getCircle(id: bigint): Promise<CircleView | null> {
  const [raw, members] = await publicClient.multicall({
    contracts: [
      {
        address: ROSCA_ADDRESS,
        abi: ROSCA_ABI,
        functionName: 'circles',
        args: [id],
      },
      {
        address: ROSCA_ADDRESS,
        abi: ROSCA_ABI,
        functionName: 'getMembers',
        args: [id],
      },
    ],
    allowFailure: false,
  });
  return toCircleView(id, raw as unknown as CircleTuple, members as Address[]);
}

/** Which members already paid the given round. */
export async function getRoundContributions(
  id: bigint,
  round: number,
  members: Address[],
): Promise<Record<Address, boolean>> {
  if (members.length === 0) return {};
  const results = (await publicClient.multicall({
    contracts: members.map((m) => ({
      address: ROSCA_ADDRESS,
      abi: ROSCA_ABI,
      functionName: 'hasContributed',
      args: [id, BigInt(round), m],
    })),
    allowFailure: false,
  })) as unknown as boolean[];
  return Object.fromEntries(
    members.map((m, i) => [m, results[i]]),
  ) as Record<Address, boolean>;
}

/** Which members already pulled their refund after a default. */
export async function getRefundStates(
  id: bigint,
  members: Address[],
): Promise<Record<Address, boolean>> {
  if (members.length === 0) return {};
  const results = (await publicClient.multicall({
    contracts: members.map((m) => ({
      address: ROSCA_ADDRESS,
      abi: ROSCA_ABI,
      functionName: 'hasRefunded',
      args: [id, m],
    })),
    allowFailure: false,
  })) as unknown as boolean[];
  return Object.fromEntries(
    members.map((m, i) => [m, results[i]]),
  ) as Record<Address, boolean>;
}

/** All circles the account ever created/joined, newest first, deduped. */
export async function getCirclesOf(account: Address): Promise<CircleView[]> {
  const ids = (await publicClient.readContract({
    address: ROSCA_ADDRESS,
    abi: ROSCA_ABI,
    functionName: 'circlesOf',
    args: [account],
  })) as bigint[];

  const unique = [...new Set(ids.map((i) => i.toString()))].map(BigInt);
  if (unique.length === 0) return [];

  const views = await Promise.all(unique.map((id) => getCircle(id)));
  return views
    .filter((v): v is CircleView => v !== null)
    .sort((a, b) => (b.id > a.id ? 1 : -1));
}

/** Latest circle id created by `creator` — used to resolve id after createCircle. */
export async function getLatestCircleIdOf(
  creator: Address,
): Promise<bigint | null> {
  const ids = (await publicClient.readContract({
    address: ROSCA_ADDRESS,
    abi: ROSCA_ABI,
    functionName: 'circlesOf',
    args: [creator],
  })) as bigint[];
  for (let i = ids.length - 1; i >= 0; i--) {
    const view = await getCircle(ids[i]);
    if (view && view.creator.toLowerCase() === creator.toLowerCase()) {
      return ids[i];
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

export function formatAmount(amount: bigint, token: TokenInfo): string {
  const s = formatUnits(amount, token.decimals);
  const [int, frac] = s.split('.');
  if (!frac) return int;
  const trimmed = frac.slice(0, 4).replace(/0+$/, '');
  return trimmed ? `${int}.${trimmed}` : int;
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function timeLeft(deadlineSec: number): string {
  const diff = deadlineSec - Math.floor(Date.now() / 1000);
  if (diff <= 0) return 'expired';
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function periodLabel(seconds: number): string {
  const days = Math.round(seconds / 86400);
  if (days === 7) return 'Weekly';
  if (days === 14) return 'Every 2 weeks';
  if (days >= 28 && days <= 31) return 'Monthly';
  return `Every ${days} day${days === 1 ? '' : 's'}`;
}

/** Deep link that opens this circle inside World App. */
export function circleDeepLink(circleId: bigint): string {
  const appId = process.env.NEXT_PUBLIC_APP_ID;
  const path = encodeURIComponent(`/circle/${circleId.toString()}`);
  return `https://world.org/mini-app?app_id=${appId}&path=${path}`;
}
