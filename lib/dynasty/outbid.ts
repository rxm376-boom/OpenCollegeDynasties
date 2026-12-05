// The outbid alert, one check for both sports: the open offers where another school leads, read
// from the same leader the recruiting board shows. An offer with no read yet is never outbid.
type Prospect = { name: string; status: string; offers: { school: string }[] };

export function outbid<P extends Prospect>(
  pool: P[],
  school: string,
  leaderOf: (p: P) => string | undefined,
  label = '',
) {
  const list = pool.filter((p) => {
    if (p.status !== 'open' || !p.offers.some((o) => o.school === school)) return false;
    const lead = leaderOf(p);
    return !!lead && lead !== school;
  });
  if (!list.length) return null;
  const head = label ? label + ': outbid' : 'Outbid';
  return {
    count: list.length,
    title: list.length === 1 ? `${head} for ${list[0].name}` : `${head} on ${list.length} players`,
    detail:
      list.length === 1
        ? `${leaderOf(list[0])} now leads for him.`
        : `Another school now leads on ${list.length} of your offers.`,
  };
}
