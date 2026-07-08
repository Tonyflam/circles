import { auth } from '@/auth';
import { AutoAuth } from '@/components/AutoAuth';
import { Navigation } from '@/components/Navigation';
import { Page } from '@/components/PageLayout';

export default async function TabsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  // Deep links (circle invites) land here without a session — AutoAuth
  // signs the user in silently without navigating away.
  if (!session) {
    console.log('Not authenticated');
  }

  return (
    <Page>
      <AutoAuth />
      {children}
      <Page.Footer className="px-0 fixed bottom-0 w-full bg-white">
        <Navigation />
      </Page.Footer>
    </Page>
  );
}
