import LeagueApp from '../../../components/dynasty/league-app';
export default async function League({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ code?: string }>;
}) {
  const [{ id }, { code }] = await Promise.all([params, searchParams]);
  return (
    <LeagueApp
      id={id}
      code={code && /^[A-Z2-9]{8}$/i.test(code) ? code.toUpperCase() : undefined}
    />
  );
}
