import { auth } from '@/auth';
import ClientProviders from '@/providers';
import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Circles — save together',
  description:
    'Rotating savings circles with people you trust. Everyone pays in each round; each round one member takes the whole pot. Verified humans only.',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await auth();
  return (
    <html lang="en">
      <body>
        <ClientProviders session={session}>{children}</ClientProviders>
      </body>
    </html>
  );
}
