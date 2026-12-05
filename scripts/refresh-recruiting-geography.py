import urllib.request,zipfile,io,csv,json,re,unicodedata
from pathlib import Path
base='https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/'
def rows(file):
 z=zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(base+file,timeout=40).read()));return list(csv.DictReader(io.StringIO(z.read(z.namelist()[0]).decode('utf-8-sig')),delimiter='\t'))
def norm(s):
 s=re.sub(r' (city|town|village|borough|municipality|CDP|unified government|metropolitan government)( \(balance\))?$','',s,flags=re.I)
 return re.sub('[^a-z0-9]','',unicodedata.normalize('NFKD',s).encode('ascii','ignore').decode().lower().replace('saint','st'))
places=rows('2024_Gaz_place_national.zip'); idx={}
for r in places:
 r={k.strip():v.strip() for k,v in r.items()};idx.setdefault(r['USPS']+'|'+norm(r['NAME']),[]).append([float(r['INTPTLAT']),float(r['INTPTLONG'])])
# State representative coordinates from the same Census release.
states=rows('2024_Gaz_state_national.zip'); centers={}
for r in states:
 r={k.strip():v.strip() for k,v in r.items()};centers[r['USPS']]=[float(r['INTPTLAT']),float(r['INTPTLONG'])]
cal=json.load(open('lib/dynasty/recruiting-calibration.json'));coords={};matched=0;weighted=0
for c in cal['cities']:
 p=idx.get(c['state']+'|'+norm(c['city']))
 if p and len(p)==1:coords[c['state']+'|'+c['city']]=p[0];matched+=1;weighted+=c['count']
out={'source':base,'year':2024,'matchedCities':matched,'totalCities':len(cal['cities']),'matchedRecords':weighted,'states':centers,'cities':coords}
Path('lib/dynasty/recruiting-geography.json').write_text(json.dumps(out,separators=(',',':'))+'\n');print({k:v for k,v in out.items() if k not in ['cities','states']})
