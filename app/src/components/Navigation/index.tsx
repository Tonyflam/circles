'use client';

import { TabItem, Tabs } from '@worldcoin/mini-apps-ui-kit-react';
import { Home, PlusCircle, User } from 'iconoir-react';
import { usePathname, useRouter } from 'next/navigation';

/**
 * Bottom tab navigation (mobile-first, per mini app guidelines).
 * Routes: /home (dashboard), /create (new circle), /profile.
 */
export const Navigation = () => {
  const router = useRouter();
  const pathname = usePathname();
  const value = pathname.startsWith('/create')
    ? 'create'
    : pathname.startsWith('/profile')
      ? 'profile'
      : 'home';

  return (
    <Tabs value={value} onValueChange={(v: string) => router.push(`/${v}`)}>
      <TabItem value="home" icon={<Home />} label="Home" />
      <TabItem value="create" icon={<PlusCircle />} label="New" />
      <TabItem value="profile" icon={<User />} label="Profile" />
    </Tabs>
  );
};
