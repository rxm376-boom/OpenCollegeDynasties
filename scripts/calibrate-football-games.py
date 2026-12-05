"""Derive full-game pace/scoring references from primary 2025 SDV releases.

Inputs (cache locally under .sites-runtime/gameplay-research):
https://github.com/sportsdataverse/sportsdataverse-data/releases/download/espn_cfb_schedules/cfb_schedule_2025.csv
https://github.com/sportsdataverse/sportsdataverse-data/releases/download/espn_cfb_team_box/team_box_2025.csv
Use the existing 2025 player-event CSV to select exactly the earlier matched-name
cohort; then join final schedules and paired nonempty team boxes by game_id.
"""
import argparse
import collections
import csv
import hashlib
import json
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.sites-runtime/gameplay-research'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--events', type=Path, default=ROOT / '.sites-runtime/history-source/player_stats_2025.csv')
parser.add_argument('--schedules', type=Path, default=CACHE / 'schedule_2025.csv')
parser.add_argument('--boxes', type=Path, default=CACHE / 'team_box_2025.csv')
parser.add_argument('--output', type=Path, default=ROOT / 'lib/dynasty/football-game-baseline.json')
args = parser.parse_args()
known = {row['name'] for row in json.loads((ROOT / 'lib/dynasty/data.json').read_text())['schools']}
ids = set()
with args.events.open(newline='') as source:
    for row in csv.DictReader(source):
        if row['season'] == '2025' and row['team'] in known and row['opponent'] in known:
            ids.add(row['game_id'])
with args.schedules.open(newline='') as source:
    schedules = {row['game_id']: row for row in csv.DictReader(source)
                 if row['season'] == '2025' and row['game_id'] in ids and row['status'] == 'STATUS_FINAL'}
boxes_by_game = collections.defaultdict(list)
with args.boxes.open(newline='') as source:
    for row in csv.DictReader(source):
        if row['game_id'] not in schedules or row['season'] != '2025':
            continue
        completed, attempted = map(int, row['completionAttempts'].split('/'))
        rushes = int(row['rushingAttempts'])
        penalties, penalty_yards = map(int, row['totalPenaltiesYards'].split('-'))
        boxes_by_game[row['game_id']].append({
            'teamId': row['team_id'], 'completions': completed, 'passAttempts': attempted,
            'rushAttempts': rushes, 'plays': attempted + rushes,
            'yards': int(row['totalYards']), 'passYards': int(row['netPassingYards']),
            'rushYards': int(row['rushingYards']), 'penalties': penalties,
            'penaltyYards': penalty_yards, 'turnovers': int(row['turnovers']),
        })
valid_boxes, excluded = {}, []
for game_id, rows in sorted(boxes_by_game.items()):
    if len(rows) != 2 or len({row['teamId'] for row in rows}) != 2:
        excluded.append({'gameId': game_id, 'reason': 'Not exactly two distinct team boxes'})
    elif any(row['plays'] == 0 for row in rows):
        excluded.append({'gameId': game_id, 'reason': 'Zero offensive attempts in a final-game box; missing or invalid source statistics'})
    else:
        valid_boxes[game_id] = rows
rows = [row for game in valid_boxes.values() for row in game]
if not schedules or not rows:
    raise ValueError('Empty full-game cohort')


def summary(values):
    ordered = sorted(values)
    return dict(n=len(values), mean=round(statistics.mean(values), 6),
                **{f'p{int(p * 100)}': ordered[round((len(ordered) - 1) * p)] for p in (.1, .25, .5, .75, .9, .95, .99)},
                min=ordered[0], max=ordered[-1])


def source(path, url):
    return {'source': url, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}


points = [int(row[key]) for row in schedules.values() for key in ('home_score', 'away_score')]
totals = [int(row['home_score']) + int(row['away_score']) for row in schedules.values()]
margins = [abs(int(row['home_score']) - int(row['away_score'])) for row in schedules.values()]
result = {
    'version': 1, 'season': 2025,
    'sources': [source(args.schedules, 'https://github.com/sportsdataverse/sportsdataverse-data/releases/download/espn_cfb_schedules/cfb_schedule_2025.csv'),
                source(args.boxes, 'https://github.com/sportsdataverse/sportsdataverse-data/releases/download/espn_cfb_team_box/team_box_2025.csv'),
                source(args.events, 'https://raw.githubusercontent.com/sportsdataverse/cfbfastR-data/main/player_stats/csv/player_stats_2025.csv')],
    'cohort': {
        'filter': 'Game IDs from 2025 player events with team+opponent exactly matching the app\'s current 138 school names; final schedule join; paired nonzero-attempt team boxes for statistical references',
        'candidateGames': len(ids), 'scoringGames': len(schedules),
        'teamStatGames': len(valid_boxes), 'teamStatRows': len(rows),
        'missingFinalSchedules': sorted(ids - schedules.keys()), 'excludedTeamStatGames': excluded,
    },
    'teamPoints': summary(points), 'gamePoints': summary(totals),
    'absoluteMargin': summary(margins),
    'gameOffensivePlays': summary([sum(row['plays'] for row in game) for game in valid_boxes.values()]),
    'teamOffensivePlays': summary([row['plays'] for row in rows]),
    'teamTotalYards': summary([row['yards'] for row in rows]),
    'teamPenalties': summary([row['penalties'] for row in rows]),
    'teamPenaltyYards': summary([row['penaltyYards'] for row in rows]),
    'teamTurnovers': summary([row['turnovers'] for row in rows]),
    'blowout21Fraction': round(sum(margin >= 21 for margin in margins) / len(margins), 6),
    'blowout35Fraction': round(sum(margin >= 35 for margin in margins) / len(margins), 6),
    'limitations': [
        'This is the same exact-name current-school cohort as football-baseline.json, not a complete 2025 FBS census. Some current app schools were lower-division in 2025.',
        'Includes overtime. These files do not identify overtime periods, so a regulation-only pace comparison cannot be made from them.',
        'Offensive plays = pass attempts + rushing attempts; NCAA rushing attempts include sacks. This does not count punts, field goals, tries or no-play penalties.',
        'Scoring and margin measures include all final games; team-stat measures exclude the explicitly listed broken zero-attempt source box.',
        'Cohort mixes strong/weak teams and different schemes. Its average is not a target for a single equal-talent or 85-versus-65 synthetic fixture.',
        'This reference measures aggregate full-game output. It does not establish coverage/blocking/concept coefficients or expert acceptance.',
    ],
}
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps({'output': str(args.output), 'cohort': result['cohort'], 'gamePoints': result['gamePoints'], 'gameOffensivePlays': result['gameOffensivePlays']}))
