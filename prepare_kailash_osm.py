"""Reproduce the Kailash OSM relation as a single open map line.

Usage: python prepare_kailash_osm.py downloaded-relation-full.json
The full relation is available at https://api.openstreetmap.org/api/0.6/relation/1661963/full.json.
This deliberately preserves the relation's 67 m gap; OSM bridge way 516365110
is not a relation member and does not have an explicit foot-access tag.
"""
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

root = Path(__file__).parent
elements = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))["elements"]
nodes = {e["id"]: e for e in elements if e["type"] == "node"}
ways = {e["id"]: e for e in elements if e["type"] == "way"}
relation = next(e for e in elements if e["type"] == "relation" and e["id"] == 1661963)
members = relation["members"]
if relation["tags"].get("route") != "hiking" or any(m["type"] != "way" for m in members):
    raise ValueError("The source relationship no longer matches the audited hiking relation")
adj = defaultdict(list)
for member in members:
    way = ways[member["ref"]]
    a, b = way["nodes"][0], way["nodes"][-1]
    adj[a].append(way["id"])
    adj[b].append(way["id"])
ends = [node for node, edges in adj.items() if len(edges) == 1]
if len(ends) != 2 or any(len(edges) > 2 for edges in adj.values()):
    raise ValueError("Source topology changed; review before rebuilding")
current = min(ends)
ordered_nodes = [current]
used = set()
while True:
    remaining = [way for way in adj[current] if way not in used]
    if not remaining:
        break
    if len(remaining) != 1:
        raise ValueError("Ambiguous OSM relation")
    way_id = remaining[0]
    used.add(way_id)
    sequence = ways[way_id]["nodes"]
    if sequence[-1] == current:
        sequence = sequence[::-1]
    if sequence[0] != current:
        raise ValueError("Disconnected relation")
    ordered_nodes.extend(sequence[1:])
    current = sequence[-1]
if len(used) != len(members) or current not in ends:
    raise ValueError("Disconnected relation")
points = [[nodes[i]["lon"], nodes[i]["lat"], None] for i in ordered_nodes]
terrain = json.loads((root / "dist/terrains/kailash.json").read_text(encoding="utf-8"))
w, s, e, n = terrain["bounds"]
if not all(w <= p[0] <= e and s <= p[1] <= n for p in points):
    raise ValueError("Relation exceeds terrain coverage")
def metres(a, b):
    lat1, lat2 = math.radians(a[1]), math.radians(b[1])
    dlat, dlon = lat2-lat1, math.radians(b[0]-a[0])
    h = math.sin(dlat/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin(dlon/2)**2
    return 2*6371008.8*math.asin(min(1, math.sqrt(h)))
distance = [0.0]
for a, b in zip(points, points[1:]):
    distance.append(distance[-1] + metres(a, b))
result = {
    "name": "冈仁波齐外环（OSM 地图路线，未闭合）",
    "points": points,
    "distances": distance,
    "segmentStarts": [0],
    "length": distance[-1],
    "source": "OpenStreetMap contributors · ODbL 1.0；地图编辑路线，非 GPS 实测",
    "sourceUrl": "https://www.openstreetmap.org/relation/1661963",
    "licenseUrl": "https://www.openstreetmap.org/copyright",
    "osmRelationVersion": relation["version"],
    "endGapMetres": round(metres(points[0], points[-1]), 1),
    "note": "OSM 关系首尾存在缺口；未补线。独立桥梁未纳入关系，步行通行性未核实。",
}
(root / "dist/kailash-osm-route.json").write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"{len(points)} points; {distance[-1]/1000:.2f} km; open gap {result['endGapMetres']} m; relation v{relation['version']}")
