import { CircleDetail } from '@/components/CircleDetail';
import { Page } from '@/components/PageLayout';
import { TopBar } from '@worldcoin/mini-apps-ui-kit-react';

export default async function CirclePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <>
      <Page.Header className="p-0">
        <TopBar title="Circle" />
      </Page.Header>
      <Page.Main className="mb-16 flex flex-col items-center justify-start gap-4">
        <CircleDetail circleId={id} />
      </Page.Main>
    </>
  );
}
