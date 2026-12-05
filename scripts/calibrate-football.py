"""Reproduce descriptive 2025 football calibration from the cached SDV player-event CSV.

Source: https://raw.githubusercontent.com/sportsdataverse/cfbfastR-data/main/player_stats/csv/player_stats_2025.csv
Run: python scripts/calibrate-football.py [--source /path/player_stats_2025.csv]
This is an event sample, not a complete full-game play-by-play census. No pace,
drive, fourth-down decision or penalty target is inferred from missing events.
"""
import argparse
import collections
import csv
import hashlib
import json
import math
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source', type=Path, default=ROOT / '.sites-runtime/history-source/player_stats_2025.csv')
parser.add_argument('--output', type=Path, default=ROOT / 'lib/dynasty/football-baseline.json')
args = parser.parse_args()
known = {s['name'] for s in json.loads((ROOT / 'lib/dynasty/data.json').read_text())['schools']}
counts = collections.Counter()
contexts = collections.defaultdict(collections.Counter)
fg_bins = collections.defaultdict(collections.Counter)
rush_yards, completion_yards, sack_losses = [], [], []
games, team_games, ids = set(), set(), set()
source_rows = 0


def present(row, field):
    return row.get(field) not in (None, '', 'NA', '0')


def numeric(row, field):
    try:
        value = float(row[field])
    except (ValueError, TypeError, KeyError):
        raise ValueError(f'Missing or invalid {field} on {row.get("game_id")}/{row.get("play_id")}')
    if not math.isfinite(value):
        raise ValueError(f'Nonfinite {field}')
    return value


def rate(numerator, denominator):
    if not denominator:
        raise ValueError('Empty calibration denominator')
    return round(numerator / denominator, 6)


def quantiles(values):
    values = sorted(values)
    return {str(p): values[round((len(values) - 1) * p)] for p in (.1, .25, .5, .75, .9, .95, .99)}


with args.source.open(newline='') as source:
    for row in csv.DictReader(source):
        source_rows += 1
        if row['season'] != '2025' or row['team'] not in known or row['opponent'] not in known:
            continue
        identity = (row['game_id'], row['play_id'])
        if identity in ids:
            raise ValueError(f'Duplicate game/play: {identity}')
        ids.add(identity)
        games.add(row['game_id'])
        team_games.add((row['game_id'], row['team']))
        counts['eventRows'] += 1
        completed = present(row, 'completion_player_id')
        incomplete = present(row, 'incompletion_player_id')
        intercepted = present(row, 'interception_thrown_player_id')
        rushing = present(row, 'rush_player_id')
        sacked = present(row, 'sack_taken_player_id')
        attempted = completed or incomplete or intercepted
        if sum((completed, incomplete, intercepted)) > 1:
            raise ValueError(f'Conflicting pass outcomes: {identity}')
        for key, observed in [('completions', completed), ('incompletions', incomplete),
                              ('passInterceptions', intercepted), ('rushEvents', rushing),
                              ('sacks', sacked), ('rushAndSackEvents', rushing and sacked),
                              ('fumbleEvents', present(row, 'fumble_player_id')),
                              ('fieldGoalAttempts', present(row, 'field_goal_attempt_player_id')),
                              ('fieldGoalsMade', present(row, 'field_goal_made_player_id')),
                              ('touchdownEvents', present(row, 'touchdown_player_id'))]:
            counts[key] += int(observed)
        if rushing:
            rush_yards.append(numeric(row, 'rush_yds'))
        if completed:
            completion_yards.append(numeric(row, 'completion_yds'))
        if sacked:
            sack_losses.append(numeric(row, 'sack_taken_stat'))
        if attempted or rushing or sacked:
            context = contexts[row['down']]
            context['scrimmageEvents'] += 1
            context['passAttempts'] += int(attempted)
            context['sacks'] += int(sacked)
            context['rushEvents'] += int(rushing)
        if present(row, 'field_goal_attempt_player_id'):
            # Export lacks actual kick-distance metadata. This is an explicit
            # estimate: yards-to-goal plus the end zone and a 7-yard hold.
            estimated_distance = numeric(row, 'yards_to_goal') + 17
            bucket = '<30' if estimated_distance < 30 else '30-39' if estimated_distance < 40 else '40-49' if estimated_distance < 50 else '50+'
            fg_bins[bucket]['attempts'] += 1
            fg_bins[bucket]['made'] += int(present(row, 'field_goal_made_player_id'))

counts['passAttempts'] = counts['completions'] + counts['incompletions'] + counts['passInterceptions']
counts['dropbacks'] = counts['passAttempts'] + counts['sacks']
if not rush_yards or not completion_yards:
    raise ValueError('Empty rush/completion cohort')
result = {
    'version': 1,
    'season': 2025,
    'source': 'https://raw.githubusercontent.com/sportsdataverse/cfbfastR-data/main/player_stats/csv/player_stats_2025.csv',
    'producer': 'sportsdataverse/cfbfastR-data (ESPN-derived player events)',
    'sha256': hashlib.sha256(args.source.read_bytes()).hexdigest(),
    'cohort': {
        'filter': 'season=2025; both team and opponent exactly match the app\'s 138 school names; aliases excluded rather than silently guessed',
        'sourceRows': source_rows,
        'games': len(games),
        'teamGames': len(team_games),
        'eventRows': counts['eventRows'],
        'uniqueGamePlayIds': len(ids),
    },
    'counts': dict(sorted(counts.items())),
    'rates': {
        'completion': rate(counts['completions'], counts['passAttempts']),
        'interceptionPerAttempt': rate(counts['passInterceptions'], counts['passAttempts']),
        'sackPerDropback': rate(counts['sacks'], counts['dropbacks']),
        'rushYardsPerCarryEvent': round(statistics.mean(rush_yards), 6),
        'yardsPerCompletion': round(statistics.mean(completion_yards), 6),
        'sackYardsLostPerSack': round(statistics.mean(sack_losses), 6),
        'rushNegativeFraction': rate(sum(y < 0 for y in rush_yards), len(rush_yards)),
        'rushZeroFraction': rate(sum(y == 0 for y in rush_yards), len(rush_yards)),
        'rush10PlusFraction': rate(sum(y >= 10 for y in rush_yards), len(rush_yards)),
        'rush20PlusFraction': rate(sum(y >= 20 for y in rush_yards), len(rush_yards)),
        'completion20PlusFraction': rate(sum(y >= 20 for y in completion_yards), len(completion_yards)),
        'completion40PlusFraction': rate(sum(y >= 40 for y in completion_yards), len(completion_yards)),
        'fieldGoalPct': rate(counts['fieldGoalsMade'], counts['fieldGoalAttempts']),
    },
    'quantiles': {
        'method': 'sorted values, index round((n-1)*p), Python round; no interpolation',
        'rushEventYards': quantiles(rush_yards),
        'completionYards': quantiles(completion_yards),
        'sackYardsLost': quantiles(sack_losses),
    },
    'histograms': {label: [[value, count] for value, count in sorted(collections.Counter(values).items())] for label, values in [('rushEventYards', rush_yards), ('completionYards', completion_yards), ('sackYardsLost', sack_losses)]},
    'byDown': {k: dict(sorted(v.items())) for k, v in sorted(contexts.items())},
    'fieldGoalsByEstimatedDistance': {k: dict(v, rate=rate(v['made'], v['attempts'])) for k, v in sorted(fg_bins.items())},
    'limitations': [
        'This is a descriptive matched-name player-event sample, not complete FBS coverage or a complete game-play census.',
        'Missing no-stat plays, penalties and many special-teams events prevent deriving pace, drive outcomes, punt rates or fourth-down decision rates.',
        'Fumble-field coverage has not been independently audited; the event count is not a complete-game fumble-rate target.',
        'Rush-event yardage excludes separately recorded sacks; NCAA official rushing comparisons must include sack attempts and lost yards consistently.',
        'Field goal distances are estimated from yards-to-goal plus 17, not measured kick distances. Overall accuracy depends on the sample distance mix.',
        'No offensive concepts, coverage calls, route progressions or blocking assignments are labeled; matchup coefficients remain documented model assumptions.',
        'Means and tails are cohort observations. They are not constants that every matchup or scheme should reproduce.',
    ],
}
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps({'output': str(args.output), 'games': len(games), 'teamGames': len(team_games), 'eventRows': counts['eventRows'], 'rates': result['rates']}))
