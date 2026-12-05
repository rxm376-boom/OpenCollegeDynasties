"""Import the recorded Nova and Ziggy reads used by the live basketball booth."""

import argparse
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re
from zipfile import ZipFile


# This take has a voiced hesitation before the scripted rebound call.
EXCLUDED_TAKES = {"clips/nova/bball-b7dc1ba0c52c0f46.ogg"}


def safe_take(topic, text):
    if topic in ("nova.shot.two.make.ordinary", "nova.shot.two.miss.ordinary"):
        # These topics can also cover an unclassified two-point shot.
        return "jumper" not in text.lower()
    if topic == "ziggy.clock.half_setup":
        # The live booth also uses these reads on settled possessions earlier in the half.
        return "half" not in text.lower() and "remaining" not in text.lower()
    return True


def main():
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("library", type=Path, help="Folder with the voice ZIPs and audio manifest")
    parser.add_argument("--output", type=Path, default=root / "public/audio/basketball")
    args = parser.parse_args()

    source = root / "components/dynasty/live/hoops-broadcast-audio.ts"
    topics = set(re.findall(r"'((?:base\.)?(?:nova|ziggy)\.[\w.]+)'", source.read_text()))
    bank = defaultdict(set)
    used = {}
    with (args.library / "audio-manifest.jsonl").open(encoding="utf-8") as manifest:
        for row in map(json.loads, manifest):
            if row["castStatus"] != "approved":
                continue
            asset = row["asset"]
            for take in row["aliases"]:
                topic = take["context_id"]
                if (
                    topic in topics
                    and asset not in EXCLUDED_TAKES
                    and take["scope"] == "fixed"
                    and take["availability"] == "production"
                    and not take["values"]
                    and safe_take(topic, row["text"])
                ):
                    bank[topic].add(asset)
                    used[asset] = row

    missing = topics - bank.keys()
    if missing:
        raise ValueError(f"Missing approved, game-ready recordings: {', '.join(sorted(missing))}")

    for voice in ("nova", "ziggy"):
        with ZipFile(args.library / f"basketball-{voice}.zip") as archive:
            for asset, row in used.items():
                if row["voice"] != voice:
                    continue
                if not re.fullmatch(rf"clips/{voice}/bball-[0-9a-f]+\.ogg", asset):
                    raise ValueError(f"Invalid asset name: {asset}")
                data = archive.read(asset)
                if sha256(data).hexdigest() != row["sha256"]:
                    raise ValueError(f"Audio checksum failed: {asset}")
                dest = args.output / asset
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(data)
    index = {topic: sorted(bank[topic]) for topic in sorted(bank)}
    (args.output / "cues.json").write_text(json.dumps(index, indent=2) + "\n", encoding="utf-8")
    print(f"Imported {len(used)} clips across {len(index)} commentary topics")


if __name__ == "__main__":
    main()
