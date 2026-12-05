"""Calibrate aggregate game rates from a cached ESPN/SportsDataverse 2025 play-stat export."""
import collections,csv,hashlib,json,statistics
from pathlib import Path
root=Path(__file__).resolve().parents[1];source=root/'.sites-runtime/history-source/player_stats_2025.csv';known={s['name'] for s in json.loads((root/'lib/dynasty/data.json').read_text())['schools']};games=collections.defaultdict(lambda:collections.Counter())
def valid(s):return s not in [None,'','NA','0']
for r in csv.DictReader(open(source)):
 if r['team'] not in known:continue
 g=games[(r['game_id'],r['team'])]
 if valid(r.get('completion_player_id')):g['completions']+=1;g['passAttempts']+=1;g['passYards']+=float(r.get('completion_yds') or 0)
 if valid(r.get('incompletion_player_id')):g['passAttempts']+=1
 if valid(r.get('interception_thrown_player_id')):g['passAttempts']+=1;g['passINT']+=1
 if valid(r.get('rush_player_id')):g['rushAttempts']+=1;g['rushYards']+=float(r.get('rush_yds') or 0)
rows=[r for r in games.values() if r['passAttempts']+r['rushAttempts']>=20];total=lambda k:sum(r[k] for r in rows)
out={'source':'https://github.com/sportsdataverse/cfbfastR-data/blob/main/player_stats/csv/player_stats_2025.csv','season':2025,'sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'teamGames':len(rows),'completionRate':round(total('completions')/total('passAttempts'),4),'passYardsPerCompletion':round(total('passYards')/total('completions'),3),'rushYardsPerAttempt':round(total('rushYards')/total('rushAttempts'),3),'interceptionRate':round(total('passINT')/total('passAttempts'),4),'passAttemptsMedian':statistics.median(r['passAttempts'] for r in rows),'rushAttemptsMedian':statistics.median(r['rushAttempts'] for r in rows)}
(root/'lib/dynasty/game-stat-baseline.json').write_text(json.dumps(out,indent=2)+'\n');print(out)
