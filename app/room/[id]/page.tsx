import CallRoom from '@/components/CallRoom';

interface Props {
  params: Promise<{ id: string }>;
}

export default async function RoomPage({ params }: Props) {
  const { id } = await params;
  return <CallRoom roomId={id} />;
}
