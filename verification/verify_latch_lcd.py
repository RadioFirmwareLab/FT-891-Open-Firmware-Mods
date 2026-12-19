"""Offline only: verify exact published recipe and test candidate on virtual radio."""
import json,hashlib
from pathlib import Path
from ft891study.radiosim import RadioSim
root=Path(__file__).resolve().parent.parent
r=json.loads((root/'out/radio-recipe.json').read_text())
d=json.loads((root/'study/data/firmware-distributions/8.json').read_text())
def build(candidate):
 stock={b:bytearray(next((root/'stock-local').glob('AH065_'+tag+'*.bin')).read_bytes()) for b,tag in [('main','M'),('panel','P')]}
 hashes={b:hashlib.sha256(i).hexdigest() for b,i in stock.items()}
 seen={b:set() for b in stock}
 for id in r['patchIds']:
  v=d['provenance'][id];u=v['url'];p=root/'study/site/web'/u if u.startswith('.') else root/'flasher/patches'/u.split('/')[-1]
  b=p.read_bytes();assert hashlib.sha256(b).hexdigest()==v['sha256']
  if candidate and id == 'key-bus': b=Path(__import__('os').environ['RFL_PATCH_JSON']).read_bytes()
  for board,t in json.loads(b).get('targets',{}).items():
   assert t['base_sha256']==hashes[board]
   for reg in t['regions']:
    off=int(reg['offset'],16) if isinstance(reg['offset'],str) else reg['offset'];data=bytes.fromhex(reg['hex'])
    span=set(range(off,off+len(data)));assert not span&seen[board] and off+len(data)<=len(stock[board]);seen[board]|=span
    if 'expect' in reg:assert stock[board][off:off+len(data)]==bytes.fromhex(reg['expect'])
    stock[board][off:off+len(data)]=data
 return bytes(stock['main']),bytes(stock['panel'])
def labels(s):
 p=s.read_main_ram_bytes(0xff2494+100,24)
 return [p[i+1:i+6].decode('ascii',errors='replace').rstrip('\x00 ') for i in range(0,24,6)]
def check(s,desc,expected=None):
 st=s.status();l=s.read_main_ram(0xff9016)
 print(desc,st.sim_ms,'latch',hex(l),'labels',labels(s),'TX',st.tx_led,s.dsp_summary().tx_active,flush=True)
 assert not st.tx_led and not s.dsp_summary().tx_active
 if expected is not None: assert l==expected
 assert not st.main_wdt_overflows and not st.panel_wdt_overflows
def tap(s,key,ms=100):
 s.key_down(key);s.step_ms(ms);s.key_up(key);s.step_ms(350)
def cat(s,c,expect):
 reply=s.cat(c,wait_ms=150);print(c,reply,flush=True);assert expect in reply
from collections import Counter
from ft891study.radiosim import lcd_pixel, render_lcd_halfblocks
def bottom(s):
 fb=s.lcd_bytes()
 return hashlib.sha256(bytes(lcd_pixel(fb,x,y) for y in range(39,48) for x in range(160))).hexdigest()[:16]
def sample(s,desc,ms=1000):
 counts=Counter()
 for _ in range(ms//20):
  s.step_ms(20)
  counts[bottom(s)]+=1
  st=s.status()
  assert not st.tx_led and not s.dsp_summary().tx_active
 print(desc,counts,flush=True)
 return counts
def setup(s):
 s.set_wdt_timeout(main_ms=2000,panel_ms=2000)
 s.boot_to_operating(timeout_ms=6500);s.step_ms(1000)
 cat(s,'AI0;','')
 cat(s,'FK01W,MODEKEYS,SSBB,FUNC:00;','FK01V,MODEKEYS,SSBB,FUNC:00;')
 s.step_ms(250)
with RadioSim(*build(False)) as s:
 setup(s)
 s.key_down('F');s.step_ms(650)
 original=sample(s,'original held LCD',500)
 s.key_down('B');s.step_ms(100);s.key_up('B');s.key_up('F');s.step_ms(350)
 original_focus=s.read_main_ram_bytes(0xff9060,2)
 print('original HSP focus',original_focus.hex(),flush=True)
 assert original_focus==bytes.fromhex('5084')
with RadioSim(*build(True)) as s:
 setup(s)
 base=s.snapshot()
 normal=sample(s,'normal LCD')
 s.key_down('F');s.step_ms(650)
 held=sample(s,'candidate held LCD',500);s.key_up('F');s.step_ms(500)
 latched=sample(s,'candidate latched LCD',5000)
 check(s,'latched state',0x80)
 assert len(held)==1 and set(held)==set(latched)==set(original) and set(normal)!=set(latched)
 tap(s,'B')
 assert s.read_main_ram_bytes(0xff9060,2)==original_focus
 check(s,'B selected original HSP focus; TNR not triggered',0)
 s.restore(base)
 tap(s,'F',550);check(s,'latch again',0x80)
 tap(s,'F');check(s,'F cancel',0)
 assert bottom(s) in normal
 s.restore(base)
 tap(s,'F',100);check(s,'short F',0)
 assert s.read_main_ram(0xff2031)&0x80
 print('short F opens F-LIST',flush=True)
 s.restore(base)
 tap(s,'F',2250);check(s,'long F',0)
 assert s.read_main_ram(0xff2023)&8
 print('long F opens stock Menu',flush=True)
 s.restore(base)
 tap(s,'F',550);check(s,'latch before page toggle',0x80)
 pg=s.read_main_ram(0xff8f99)
 tap(s,'CLAR');check(s,'CLAR selects next page',0)
 assert s.read_main_ram(0xff8f99)==(pg^1)
 print('PASS: LCD persistence, original HSP, no TX, F cancel, stock short/long F, P1/P2',flush=True)
