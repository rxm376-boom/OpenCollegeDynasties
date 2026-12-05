import LeagueHub from '../../components/dynasty/leagues';
export default async function Leagues({
  searchParams,
}: {
  searchParams: Promise<{ join?: string }>;
}) {
  const { join } = await searchParams;
  return (
    <LeagueHub joinCode={join && /^[A-Z2-9]{8}$/i.test(join) ? join.toUpperCase() : undefined} />
  );
}
