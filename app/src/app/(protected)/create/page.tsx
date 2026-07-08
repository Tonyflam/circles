import { CreateCircle } from '@/components/CreateCircle';
import { Page } from '@/components/PageLayout';
import { TopBar } from '@worldcoin/mini-apps-ui-kit-react';

export default function CreatePage() {
  return (
    <>
      <Page.Header className="p-0">
        <TopBar title="Start a circle" />
      </Page.Header>
      <Page.Main className="mb-16 flex flex-col items-center justify-start gap-4">
        <CreateCircle />
      </Page.Main>
    </>
  );
}
