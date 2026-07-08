import { auth } from '@/auth';
import { Landing } from '@/components/Landing';
import { redirect } from 'next/navigation';

export default async function Home() {
  // If the webview reloads (crash, deep link, etc.) an authenticated user
  // must land back in the app, not on the sign-in screen.
  const session = await auth();
  if (session) redirect('/home');
  return <Landing />;
}
