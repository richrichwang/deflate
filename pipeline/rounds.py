"""Freeze reproducible practice rounds. Each round has 14 study days and 7 reveal days."""
from datetime import date, timedelta
from pathlib import Path
import json
import random

ROOT = Path(__file__).resolve().parent.parent
DAYS = [(date(2026, 9, 7) + timedelta(days=i)).isoformat() for i in range(21)]
# Aliases are just display names. They do not indicate a real venue or location.
ALIASES = """Atlas Echo Comet Beacon Nimbus Delta Orion Pulsar Indigo Cedar Falcon Quartz
Zephyr Vega Iris Cobalt Flint Nova Lunar Ember Fjord Willow Lumen Aurora Moss Cypress
Solar River Slate Maple Halley Opal Dune Birch Juno Finch Reef Coral Tide Lotus Aspen
Ruby Fern Vesper Zinnia Grove Wren Ion Neon Kestrel Halo Terra Jade Arbor Mars Lake
Sage Aster Olive Ridge Ash Jasper Swift Copper Vale Everest Oak Briar Elm Sable Star
Cosmo Osprey Violet Sun Robin Snow Willow Rain Haven Cloud Lyra Dusk Sky Solstice
Pine Onyx Frost Pinecone Cyan Olive Fox Forest Otter Summit Clay Bay Pearl Mint
Pluto Clover Kite Lotus Hazel Cove Leaf Blue Haze Pulse Sagebrush Dew Coraline Bolt
Drift Creek Elmwood Ashby Hazelwood Acorn Juniper Dawn Claymore Topaz Flux Walnut
Meteor Rock Lynx Moon Owl Argon Valeo Aspenwood Catkin Rocket Dawnlight Pond Gem""".split()
ALIASES = list(dict.fromkeys(ALIASES))
# Percentile bands by PAST total only. Later boards are a closer contest.
BANDS = [('Open field',0,100), ('Middle mile',45,65), ('Heavy hitters',85,100),
         ('Underdogs',20,40), ('Close call',67,75), ('Photo finish',80,84)]


def eligible(panel):
    """Require 14 known daily measurements and positive trailing traffic."""
    totals = {}
    for key, series in panel.items():
        history = series['bytes'][:14]
        if len(history) == 14 and None not in history and sum(history) > 0:
            totals[key] = sum(history)
    return totals


def freeze(panel):
    totals = eligible(panel)
    ordered = sorted(totals, key=lambda k: (totals[k], k))
    rng = random.Random(27)
    boards = []
    rejected = []
    used = set()
    for idx, (name, low, high) in enumerate(BANDS):
        population = sorted(set(ordered[len(ordered)*low//100:len(ordered)*high//100]) - used)
        for draw in range(1, 201):
            keys = rng.sample(population, 20)
            if any(len(panel[k]['bytes']) != 21 or None in panel[k]['bytes'][14:] for k in keys):
                rejected.append([idx+1, draw, 'incomplete'])
                continue
            if sum(sum(panel[k]['bytes'][14:]) for k in keys) == 0:
                rejected.append([idx+1, draw, 'no traffic'])
                continue
            break
        else:
            raise ValueError('Could not freeze a complete board.')
        used.update(keys)
        sites = []
        for i, k in enumerate(keys):
            sites.append({'id': f'{idx+1}-{i+1:02d}', 'name': ALIASES[idx*20+i],
                          'bytes': panel[k]['bytes'], 'bones': panel[k]['bones'][:14]})
        boards.append(dict(name=name, band=[low, high], sites=sites))
    return dict(version='2026-09-v1', dates=DAYS, eligible=len(totals), rejected=rejected, rounds=boards)


def main():
    import pyarrow.parquet as pq
    panel = {}
    for row in pq.read_table(ROOT / '.cache/daily.parquet', columns=['key','day','bytes','bones']).to_pylist():
        s = panel.setdefault(row['key'], dict(bytes=[None]*21, bones=[None]*21))
        day = DAYS.index(str(row['day']))
        for column in ('bytes','bones'):
            s[column][day] = row[column]
    data = freeze(panel)
    (ROOT / 'dist/rounds.json').write_text(json.dumps(data, separators=(',',':'))+'\n')
    (ROOT / 'dist/audit.json').write_bytes((ROOT / 'pipeline/audit.json').read_bytes())
    print(f"{data['eligible']:,} eligible, {len(data['rounds'])} rounds, {len(data['rejected'])} rejected draws.")


if __name__ == '__main__':
    main()
