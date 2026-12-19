"""Convert a local KML recording without changing its track."""
from pathlib import Path
from datetime import datetime
import json, math, sys, xml.etree.ElementTree as ET

ROOT = Path(__file__).parent
NS = {'k':'http://www.opengis.net/kml/2.2', 'gx':'http://www.google.com/kml/ext/2.2'}

def distance(a,b):
    x1,y1,x2,y2=map(math.radians,[a[0],a[1],b[0],b[1]])
    return 12742017.6*math.asin(min(1, math.sqrt(math.sin((y2-y1)/2)**2+math.cos(y1)*math.cos(y2)*math.sin((x2-x1)/2)**2)))

def main(path):
    tree=ET.parse(path); tracks=tree.findall('.//gx:Track',NS)
    if len(tracks)!=1: raise ValueError('Expected exactly one recorded track')
    track=tracks[0]
    points=[list(map(float,e.text.split())) for e in track.findall('gx:coord',NS)]
    times=[datetime.fromisoformat(e.text.replace('Z','+00:00')).timestamp()*1000 for e in track.findall('k:when',NS)]
    if len(points)<2 or len(points)!=len(times) or any(len(p)!=3 or not all(map(math.isfinite,p)) for p in points):
        raise ValueError('Invalid track coordinates or timestamps')
    distances=[0.0]
    for a,b in zip(points,points[1:]): distances.append(distances[-1]+distance(a,b))
    route={'name':'南太行经典路线徒步（双底村-郭亮村）','points':points,'distances':distances,
           'times':times,'segmentStarts':[0], 'length':distances[-1],
           'maxAltitude':max(p[2] for p in points),'minAltitude':min(p[2] for p in points),
           'source':'本地 KML 导入'}
    (ROOT/'dist/taihang-route.json').write_text(json.dumps(route,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    print(f'{len(points)} points; {distances[-1]/1000:.2f} km')

if __name__=='__main__': main(sys.argv[1])
