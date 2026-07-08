'use client';

/**
 * Username lookup via the public World usernames service.
 * Batch-resolves wallet addresses to { username, profilePictureUrl }.
 * Falls back silently — callers should render a short address when missing.
 */

export interface UserProfile {
  username?: string;
  profilePictureUrl?: string;
}

const cache = new Map<string, UserProfile>();

export async function lookupProfiles(
  addresses: string[],
): Promise<Map<string, UserProfile>> {
  const result = new Map<string, UserProfile>();
  const missing: string[] = [];

  for (const raw of addresses) {
    const addr = raw.toLowerCase();
    const hit = cache.get(addr);
    if (hit) result.set(addr, hit);
    else missing.push(addr);
  }
  if (missing.length === 0) return result;

  try {
    const res = await fetch('https://usernames.worldcoin.org/api/v1/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ addresses: missing }),
    });
    if (res.ok) {
      const data: Array<{
        address: string;
        username?: string;
        profile_picture_url?: string;
      }> = await res.json();
      for (const entry of data) {
        const profile: UserProfile = {
          username: entry.username,
          profilePictureUrl: entry.profile_picture_url,
        };
        cache.set(entry.address.toLowerCase(), profile);
        result.set(entry.address.toLowerCase(), profile);
      }
    }
  } catch {
    // Non-fatal — UI falls back to short addresses.
  }

  // Cache misses too, so we don't refetch addresses without a username.
  for (const addr of missing) {
    if (!cache.has(addr)) cache.set(addr, {});
    if (!result.has(addr)) result.set(addr, cache.get(addr)!);
  }
  return result;
}
