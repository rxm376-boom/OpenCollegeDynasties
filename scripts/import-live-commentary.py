"""Build the live booth's cue banks from the recorded packs in audio-library."""

import argparse
from collections import defaultdict
from contextlib import ExitStack
from hashlib import sha256
import json
from pathlib import Path
import re
from zipfile import ZipFile

from football_ziggy_profiles import topics as ziggy_context_topics

ROOT = Path(__file__).resolve().parent.parent
LIVE = ROOT / "components/dynasty/live"
DOWN = {"first": 1, "second": 2, "third": 3, "fourth": 4}
SIDE = {"their own": "own", "the opponent's": "opponent", "opponent's": "opponent"}
FOOTBALL_FAMILIES = set("""
    gain loss run_gain_recap pass_gain_recap catch catch_first_down first_down no_gain sack
    incomplete touchdown catch_touchdown defensive_touchdown return_touchdown scoring_recap
    score_tied try_made try_failed safety kick_good kick_missed blocked_kick interception
    fumble touchback fair_catch turnover_on_downs return_yards punt_distance out_of_bounds
    penalty_recap penalty_after kickoff_setup punt_setup field_goal_setup field_goal_for_lead
    field_goal_to_tie clock_recap down_distance field_position jersey_credit goal_to_go
    period_end game_final halftime handoff toss throw_on_move pass_release pump_fake
    fumble_recovery turnover_recap overtime team_drive possession time_remaining deep_pass
    short_pass end_zone_throw punt_in_flight timeout tackle catch_in_space return_underway
    run_concept formation
""".split())
FOOTBALL_TAGS = set("""
    goal_line red_zone own_territory other_territory quarter_1 quarter_2 quarter_3 quarter_4
    overtime late_half late_game late third fourth short short_gain chunk long_gain marker
    opening tie tied lead ahead extend closer one_score two_scores first_half second_half
    first_down second_down third_down fourth_down explosive contact pass receiving rush rushing
    rush_keeper turnover return field_goal touchdown safety kickoff deep near_midfield
    first second third fourth_final fourth_ot edge middle sideline yards_after untouched final
    time_expiring change_of_half touchback short_field near_midfield right left close
    late_score late_stop possession_hold tight room contact quick underneath screen roll
""".split())
FOOTBALL_EXACT = {
    "formation": ("formation",),
    "run_concept": ("runConcept",),
    "gain": ("gainYards",),
    "first_down": ("gainYards",),
    "pass_gain_recap": ("gainYards",),
    "team_drive": ("fieldSide", "yardLine"),
    "time_remaining": ("period", "clockRead"),
    "loss": ("lossYards",),
    "run_gain_recap": ("gainYards",),
    "sack": ("lossYards",),
    "return_yards": ("returnYards",),
    "punt_distance": ("kickYards",),
    "down_distance": ("down", "toGo"),
    "penalty_after": ("down", "toGo"),
    "goal_to_go": ("down",),
    "field_position": ("fieldSide", "yardLine"),
    "punt_setup": ("fieldSide", "yardLine"),
    "field_goal_setup": ("kickDistance",),
    "jersey_credit": ("jersey",),
    "period_end": ("period",),
    "scoring_recap": ("leadMargin",),
}
FOOTBALL_FALLBACKS = set("""
    pass_protection pressure_breakdown pass_read coverage_space coverage_stop contested_catch
    dropped_pass interception_read sack_pressure rush_blocking cutback broken_tackle
    tackle_position short_yardage_stop turnover fumble_mechanics return_blocking blocked_kick
    field_goal_conditions onside_context fourth_down red_zone clock_strategy score_strategy
    penalty_impact timeout_strategy drive_possession drive_stalled replay_generic
""".split())
# Raw takes need a more specific trigger than their archive family. These patterns recognize
# complete observations. A number, proper name or more specific game claim disqualifies the take.
UNSUPPORTED_ARCHIVE = re.compile(
    r"\b(?:\d+|first|second|third|fourth|quarter|half(?:time)?|minute|seconds?|today|"
    r"this season|last (?:week|game|drive|time)|overtime|lead|margin|score[d]?|touchdown|"
    r"field goal|end zone|red zone|goal line|(?:one|two|three|four|five|six|seven|eight|nine|ten) "
    r"(?:yards?|times?|touchdowns?|scores?|points?|games?|catches|carries)|"
    r"wind|rain|snow|dome|Madden|NFL|Super Bowl|league|playoffs?|championship|watch|look at|"
    r"he(?:'|’)s one of|\b(?:Al|John|Pat|Brady|Favre)\b|\b(?:um|uh)\b)\b",
    re.IGNORECASE,
)
ARCHIVED_ZIGGY = {
    "sack": ({"sack_pressure", "pressure_breakdown"}, r"\b(?:sack(?:ed)?|(?:drag|bring|get|take)\w* (?:him|the quarterback) down)\b"),
    "interception": ({"interception_read", "coverage_space", "turnover", "pass_read"}, r"\b(?:intercept(?:ed|ion)|picked (?:it|him) off|comes away with the takeaway)\b"),
    "drop": ({"dropped_pass", "coverage_stop"}, r"\b(?:drops? it|dropped (?:the pass|it)|could(?:n't| not) (?:hold on|come up with it)|force the drop)\b"),
    "incomplete": ({"pass_read", "coverage_space", "coverage_stop"}, r"\b(?:pass (?:falls|is) incomplete|pass away incomplete|tip(?:s|ped)? it away|knock(?:s|ed)? (?:it|the pass) away)\b"),
    "fumble": ({"turnover", "fumble_mechanics"}, r"\b(?:fumble[ds]?|(?:knock|strip)\w* the ball (?:right )?(?:out|loose)|pops? loose)\b"),
    "rush_success": ({"rush_blocking", "drive_possession", "cutback"}, r"\b(?:good run|nice run|great run|good gain on the ground|nice piece of running|nice job running|gained? some good yardage on the ground)\b"),
    "rush_stop": ({"rush_blocking", "drive_possession", "short_yardage_stop", "tackle_position"}, r"\b(?:shut down the run|stopped? (?:the run|him) for (?:no gain|a loss)|nowhere to run|no room to run)\b"),
    "pass_read": ({"pass_read", "coverage_space", "drive_possession"}, r"\b(?:good (?:pass|throw|catch)|nice (?:pass|throw|catch)|completed? (?:the|that) pass|(?:finds|found) (?:an|the) open (?:man|receiver))\b"),
}
CONTEXT_SPECIFIC = {
    "sack": r"\b(?:blitz|linebacker|defensive back|coverage|third|beat|strips?|fumble)\b",
    "interception": r"\b(?:single|zone|blitz|linebacker|safety|up front|touch|returned?|almost|lucky|missed|never)\b",
    "drop": r"\b(?:deflected|weather|contact|tip|tight|pressure|tackle|forced|open|hit|line)\b",
    "incomplete": r"\b(?:man to man|zone|blitz|linebacker|contact|deep|open|closely)\b",
    "fumble": r"\b(?:loses possession|turnover|recover(?:y|ed)|blitz|linebacker|defensive back|big hit|quarterback)\b",
    "rush_success": r"\b(?:draw|cutback|counter|pitch|toss|fak(?:e|ed)|outside|inside|middle|blocks?|tackles?|left|right|runner's|running back)\b",
    "rush_stop": r"\b(?:draw|cutback|counter|pitch|toss|outside|inside|middle|left|right|linebacker)\b",
    "pass_read": r"\b(?:blitz|deep|quick|single|zone|pressure|receiver's|left|right|tight end|wideout|crossing|sideline|screen|behind|in stride|first down)\b",
}


# Each additional archive category has a positive match to a fact reported to the live booth.
# The exclusion limits unrelated game claims, play designs, and personal history.
RESULT_ARCHIVE = {
    "chains": (
        {"drive_possession", "drive_trend", "rush_blocking", "pass_read"},
        r"\b(?:move the chains|new set of downs|enough for (?:a|the) first down|gets? (?:the|a) first down)\b",
        r"first down|\b(?:third|fourth)\b",
    ),
    "score_rush": (
        {"drive_possession", "score_strategy", "rush_blocking", "goal_line"},
        r"\b(?:run it in|runs? it in|rushing touchdown|(?:back|runner) (?:takes it|powers it|goes) in|gets? in on the ground)\b",
        r"touchdown|score[d]?|end zone",
    ),
    "score_pass": (
        {"drive_possession", "score_strategy", "pass_read", "coverage_space"},
        r"\b(?:touchdown pass|catch for (?:a|the) touchdown|found (?:his|the) (?:man|receiver|target) for the score|(?:throw|pass)\w* (?:it )?for the touchdown)\b",
        r"touchdown|score[d]?|end zone",
    ),
    "punt": (
        {"drive_stalled", "drive_possession"},
        r"\b(?:have to punt|will have to punt|set to punt|punt it away|bring on the punt team)\b",
        r"\bfourth\b",
    ),
    "made_field_goal": (
        {"field_goal_conditions", "score_strategy"},
        r"\b(?:good kick|(?:field goal|kick) (?:is|was) good|knocks? (?:it|the kick) through|split(?:s)? the uprights)\b",
        r"field goal",
    ),
    "missed_field_goal": (
        {"field_goal_conditions", "score_strategy"},
        r"\b(?:(?:kick|field goal) (?:is|was) no good|misses? (?:the|that) field goal|missed field goal)\b",
        r"field goal",
    ),
    "defense_stop": (
        {"drive_possession", "drive_stalled", "coverage_stop", "tackle_position"},
        r"\b(?:good stop|great stop|good job (?:there )?by the defense|give (?:the defense|that defense) credit|defense (?:came|comes) up with (?:a|the) stop)\b",
        r"(?!)",
    ),
    "late_drive": (
        {"clock_strategy", "timeout_strategy", "score_strategy"},
        r"\b(?:have to hurry|need to hurry|must hurry|get to the line quickly|clock (?:keeps|is still) running)\b",
        r"\b(?:late|clock|hurry|time)\b",
    ),
}
RESULT_EXTRAS = re.compile(
    r"\b(?:blitz|deflection|one[- ]on[- ]one|fumble|intercept\w*|sack|two[- ]minute|"
    r"running back|wide receiver|tight end|linebacker|quarterback|defensive back|"
    r"sideline|roll(?:ing)? out|draw play|screen play|counter|pitch|toss|"
    r"right side|left side|middle|longest|in a row|last time|all game|all day|"
    r"lost yards|short yardage|confused|still have|blind side|getting the ball back)\b", re.I
)


def rows(path):
    with path.open(encoding="utf-8") as stream:
        return list(map(json.loads, stream))


def json_file(path):
    return json.loads(path.read_text(encoding="utf-8"))


def voice_line(row):
    return not row.get("durationOutlier") and not re.search(r"\b(?:um|uh)\b", row["text"], re.I)


def exact_values(family, slots):
    keys = FOOTBALL_EXACT.get(family, ())
    if not keys or set(slots) != set(keys):
        return
    values = []
    for key in keys:
        value = slots[key]
        if key == "down":
            value = DOWN.get(value, value)
        if key == "clockRead":
            value = {
                "a minute": 60, "one minute": 60, "two minutes": 120,
                "three minutes": 180, "four minutes": 240, "five minutes": 300,
                "ten minutes": 600, "fifteen seconds": 15, "thirty seconds": 30,
                "forty-five seconds": 45,
            }.get(value)
            if value is None:
                return
        if key == "period":
            if isinstance(value, int):
                value = next((word for word, n in DOWN.items() if n == value), None)
            elif isinstance(value, str):
                value = value.split()[0]
            if value not in DOWN:
                return
            if family == "time_remaining":
                value = DOWN[value]
        if key == "fieldSide":
            value = SIDE.get(value.replace("’", "'"), value)
            if value not in {"own", "opponent"}:
                return
        if key in {"formation", "runConcept"}:
            value = value.removeprefix("the ").removeprefix("a ").removeprefix("an ").replace(" ", "-")
        if isinstance(value, str) and value.endswith((" yard", " yards")):
            value = value.split()[0]
        if value is None:
            return
        values.append(str(value))
    return ".".join(values)


def football_base(alias):
    if alias.get("scope") == "pilot-only" or not alias["entry"].startswith("nova."):
        return
    family = alias["entry"].removeprefix("nova.")
    if family not in FOOTBALL_FAMILIES:
        return
    slots = alias.get("slots", {})
    if not slots:
        return alias["entry"]
    values = exact_values(family, slots)
    if values is None:
        return
    if family in {"gain", "loss", "return_yards"}:
        return "nova." + ("return" if family == "return_yards" else family) + "." + values
    return f"nova.{family}.exact.{values}"


def football_expansion(alias):
    family = alias["family"]
    context = alias["context_id"]
    if family.startswith("ash."):
        if alias["scope"] == "fixed" and family.removeprefix("ash.") in FOOTBALL_FALLBACKS:
            return "ziggy." + family.removeprefix("ash.")
        return
    family = family.removeprefix("nova.")
    if family not in FOOTBALL_FAMILIES:
        return
    variant = context.removeprefix(family + ".")
    if alias["scope"] == "fixed":
        tokens = set(variant.split("."))
        if tokens <= FOOTBALL_TAGS | {"generic"}:
            if family == "game_final" and "tie" in tokens:
                return
            return "nova." + context
    if alias["scope"] != "firm_values":
        return
    values = exact_values(family, alias["values"])
    if values is None:
        return
    if family in {"gain", "loss", "return_yards"}:
        return "nova." + ("return" if family == "return_yards" else family) + "." + values
    if family == "team_drive" and variant != "spot":
        return
    if family == "scoring_recap" and variant == "margin":
        return f"nova.scoring_recap.margin.{values}"
    suffix = variant.removeprefix("exact.")
    if family == "period_end" and suffix not in {"exact", "first", "second", "third"}:
        if suffix not in FOOTBALL_TAGS:
            return
        values += "." + suffix
    return f"nova.{family}.exact.{values}"


def football_ziggy(row, entry):
    line = row["text"]
    family = entry.get("parentFamily", "").removeprefix("ash.")
    if len(line.split()) < 5 or row["seconds"] > 8:
        return []
    # Keep sentence openings clean and discard named subjects and context-dependent fragments.
    if re.search(r"\b[A-Z][a-z]+(?:-?[A-Z][a-z]+| [A-Z][a-z]+)\b", line):
        return []
    topics = []
    if not UNSUPPORTED_ARCHIVE.search(line):
        topics.extend(
            "ziggy." + topic
            for topic, (families, pattern) in ARCHIVED_ZIGGY.items()
            if family in families
            and re.search(pattern, line, re.I)
            and not re.search(CONTEXT_SPECIFIC[topic], line, re.I)
        )
    for topic, (families, pattern, permitted) in RESULT_ARCHIVE.items():
        if family not in families or not re.search(pattern, line, re.I):
            continue
        if topic == "late_drive" and entry["window"] != "before_snap":
            continue
        if topic not in {"late_drive", "punt"} and entry["window"] == "before_snap":
            continue
        extra = re.sub(permitted, "", line, flags=re.I)
        if not UNSUPPORTED_ARCHIVE.search(extra) and not RESULT_EXTRAS.search(extra):
            topics.append("ziggy." + topic)
    return topics


def copy_audio(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def add(bank, recordings, out, archive, file, row, topics):
    if not topics or not voice_line(row):
        return
    data = archive.read(row["asset"])
    if not data.startswith(b"OggS") or sha256(data).hexdigest() != row["sha256"]:
        raise ValueError(f"Audio checksum failed: {file}")
    if row["sha256"] in recordings:
        file = recordings[row["sha256"]]
    else:
        copy_audio(out / file, data)
        recordings[row["sha256"]] = file
    for topic in topics:
        bank.setdefault(topic, set()).add(file)


def football(library, out, bank, recordings):
    for folder, name, pack, selector, voice in (
        ("nova", "nova-clips.jsonl", "nova-football-voice-library.zip", football_base, "nova"),
        ("expansion", "audio-manifest.jsonl", "football-nova-variations.zip", football_expansion, "nova"),
        ("expansion", "audio-manifest.jsonl", "football-ziggy-fallbacks.zip", football_expansion, "ziggy"),
    ):
        directory = library / folder
        with ZipFile(directory / pack) as archive:
            for row in rows(directory / name):
                if row.get("voice", voice) != voice:
                    continue
                topics = {key for alias in row["aliases"] if (key := selector(alias))}
                file = f"clips/{voice}/{row['id']}.ogg"
                add(bank, recordings, out, archive, file, row, topics)

    directory = library / "ziggy"
    catalog = json_file(directory / "ziggy-voice-catalog.json")["entries"]
    with ZipFile(directory / "ziggy-football-analysis.zip") as archive:
        for row in rows(directory / "ziggy-clips.jsonl"):
            add(bank, recordings, out, archive, f"clips/ziggy/{row['key']}.ogg", row,
                football_ziggy(row, catalog[row["entry"]]) +
                ziggy_context_topics(row, catalog[row["entry"]]))


def basketball(library, out, bank, recordings):
    code = "\n".join((LIVE / f"hoops-{name}.ts").read_text() for name in (
        "broadcast-audio", "commentary-context",
    ))
    topics = set(re.findall(r"'((?:base\.)?(?:nova|ziggy)\.[\w.]+)'", code))
    with ExitStack() as stack:
        packs = {v: stack.enter_context(ZipFile(library / f"basketball-{v}.zip"))
                 for v in ("nova", "ziggy")}
        for row in rows(library / "audio-manifest.jsonl"):
            if row["castStatus"] != "approved":
                continue
            take_topics = {
                a["context_id"] for a in row["aliases"]
                if a["context_id"] in topics and a["scope"] == "fixed" and not a["values"]
                and a["availability"] == "production"
                and not (a["context_id"] in {"nova.shot.two.make.ordinary", "nova.shot.two.miss.ordinary"}
                         and "jumper" in row["text"].lower())
            }
            for alias in row["aliases"]:
                key = alias["context_id"]
                values = alias["values"]
                if (key.startswith("nova.values.") and len(values) == 1
                        and alias["scope"] == "fixed" and alias["availability"] == "production"):
                    value = next(iter(values.values()))
                    if isinstance(value, int):
                        take_topics.add(f"{key}.{value}")
            add(bank, recordings, out, packs[row["voice"]], row["asset"], row, take_topics)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--library", type=Path, default=ROOT / "audio-library")
    parser.add_argument("--output", type=Path, default=ROOT / "public/audio")
    args = parser.parse_args()
    for sport, importer in (("football", football), ("basketball", basketball)):
        out = args.output / sport
        path = out / "cues.json"
        bank = {k: set(v) for k, v in json_file(path).items()}
        recordings = {
            sha256((out / file).read_bytes()).hexdigest(): file
            for file in sorted({p for files in bank.values() for p in files})
        }
        if sport == "football":
            bank = {topic: files for topic, files in bank.items() if not topic.startswith("ziggy.context.")}
        importer(args.library / sport, out, bank, recordings)
        path.write_text(json.dumps({k: sorted(v) for k, v in sorted(bank.items())}, indent=2) + "\n")
        counts = defaultdict(set)
        for files in bank.values():
            for file in files:
                if not (out / file).is_file():
                    raise ValueError(f"Missing audio: {sport}/{file}")
                counts[file.split("/")[1]].add(file)
        print(sport, len(bank), "topics;", {voice: len(files) for voice, files in counts.items()})


if __name__ == "__main__":
    main()
