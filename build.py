"""Validate and package the existing buildless dist; never include workspace secrets."""
from pathlib import Path
from html.parser import HTMLParser
import json, re, subprocess, tarfile, hashlib

ROOT=Path(__file__).parent
DIST=ROOT/'dist'

class Document(HTMLParser):
    def __init__(self):super().__init__();self.ids=[];self.assets=[]
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        if attrs.get('id'):self.ids.append(attrs['id'])
        asset=attrs.get('src') or (attrs.get('href') if tag=='link' else None)
        if asset and not re.match(r'(?:https?:|data:|#)',asset):self.assets.append(asset)

doc=Document();doc.feed((DIST/'index.html').read_text(encoding='utf-8'))
assert len(doc.ids)==len(set(doc.ids)),'Duplicate HTML ids'
for asset in doc.assets:assert (DIST/asset).is_file(),asset
app=(DIST/'app.js').read_text(encoding='utf-8')
for element in re.findall(r"\$\('([^']+)'\)",app):assert element in doc.ids,element
for script in sorted([*DIST.glob('*.js'),*DIST.glob('*.mjs')]):
    subprocess.run(['node','--check',str(script)],check=True)
    for asset in re.findall(r"from\s+['\"](\./[^'\"]+)['\"]",script.read_text(encoding='utf-8')):
        assert (script.parent/asset).is_file(),asset
index=json.loads((DIST/'dem-index.json').read_text(encoding='utf-8'))
for item in index:assert json.loads((DIST/item['url']).read_text(encoding='utf-8'))['bounds']==item['bounds']
catalog=json.loads((DIST/'catalog.json').read_text(encoding='utf-8'))
for item in catalog:
    if item.get('imageryUrl'):
        assert (DIST/item['imageryUrl']).is_file(), item['imageryUrl']
        terrain=json.loads((DIST/item['terrainUrl']).read_text(encoding='utf-8'))
        assert item.get('imageryBounds')==terrain['bounds'], item['id']
files=sorted(p for p in DIST.rglob('*') if p.is_file())
for f in files:
    assert not (f.name.startswith('.env') or f.suffix.lower() in ['.pem','.key'] or '.git' in f.parts),f.name
out=ROOT/'checks';out.mkdir(exist_ok=True)
archive=out/'shoushanlu-v2-static.tar.gz'
with tarfile.open(archive,'w:gz') as tar:
    for f in files:tar.add(f,arcname=str(Path('dist')/f.relative_to(DIST)))
report={'passed':True,'kind':'buildless-static','files':len(files),'htmlIds':len(doc.ids),'bundledDEMs':len(index),'archive':str(archive),'bytes':archive.stat().st_size,'sha256':hashlib.sha256(archive.read_bytes()).hexdigest()}
(out/'build-result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))
