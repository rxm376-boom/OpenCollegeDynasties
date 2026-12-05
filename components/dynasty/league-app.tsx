'use client';
import DynastyApp from './app';
import { LeagueLoading, LeagueLobby } from './leagues';
import { useLeague } from './use-league';

/**
 * A league page: the lobby until the season starts, then the full game for members. Anyone else
 * who opens it sees the join screen.
 */
export default function LeagueApp({ id, code }: { id: string; code?: string }) {
  const league = useLeague(id, code);
  const s = league.state;
  return (
    <>
      {s?.me && s.league.status === 'active' ? (
        league.view ? (
          <DynastyApp league={league} />
        ) : (
          <LeagueLoading league={league} />
        )
      ) : (
        <LeagueLobby league={league} code={code} />
      )}
    </>
  );
}
