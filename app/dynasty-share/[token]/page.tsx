import DynastyApp from '../../../components/dynasty/app';
export default async function Share({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <DynastyApp shareToken={token} />;
}
