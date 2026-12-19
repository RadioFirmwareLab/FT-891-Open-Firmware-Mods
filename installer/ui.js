const $=id=>document.getElementById(id);
let prepared=null, session=null, selected=null, busy=false, saved=false, report=null, retired=false;
const log=(message)=>{$('log').textContent+=message+'\n'; $('log').scrollTop=$('log').scrollHeight;};
const ui={log,progress:(v,msg)=>{$('progress').value=v;$('progress-label').textContent=msg||'';},diagnostics:r=>{report=r;}};
function status(message){$('status').textContent=message;}
function setControls(){
 $('prepare').disabled=busy||!!session;
 $('archive').disabled=busy||!!session;
 $('backup').disabled=busy||!!session;
 $('download').disabled=busy||!prepared||!!session;
 $('mode').disabled=busy||!!session||!prepared;
 $('dry').disabled=retired||busy||!prepared||!saved||!$('saved').checked||!!session||!$('ready').checked||!navigator.serial;
 $('cancel').disabled=busy||!session;
 $('confirm').disabled=busy||!session;
 $('write').disabled=retired||busy||!session?.active||$('confirm').value!==(selected?.code||'')||!$('saved').checked;
 $('saved').disabled=busy||!!session||!saved;
 $('ready').disabled=busy||!!session;
}
function resetPrep(){prepared=null;saved=false;$('saved').checked=false;$('ready').checked=false;$('confirm').value='';$('details').textContent='';setControls();}
function fileBytes(file){requireThat(file&&file.size<=32*1024*1024,"Choose an installer ZIP under 32 MiB.");return file.arrayBuffer().then(b=>new Uint8Array(b));}
function download(name,bytes,type){const url=URL.createObjectURL(new Blob([bytes],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
$('archive').onchange=$('backup').onchange=resetPrep;
$('prepare').onclick=async()=>{
 busy=true;resetPrep();status('Verifying archive offline…');
 try{
  const entries=await extractZipEntries(await fileBytes($('archive').files[0]));
  const backup=$('backup').files[0]?await extractZipEntries(await fileBytes($('backup').files[0])):entries;
  prepared=await prepareArchive(entries,PLAN,backup);
  $('details').textContent='Original MAIN: '+prepared.report.originalCode+'\nNew MAIN: '+prepared.report.newCode+'\nNew SHA-256: '+prepared.report.candidateMainSha256+'\nFRAM: both 32 KiB passes match\nPANEL / DSP: unchanged';
  status('Offline verification passed. Download the private recovery bundle.');
 }catch(e){status('STOP: '+e.message);log(e.message);}
 finally{busy=false;setControls();}
};
$('download').onclick=()=>{
 const p=prepared;
 const zip=createZipArchive([
 {name:'MAIN-RFL-'+p.report.newCode+'.bin',data:p.candidate},
 {name:'MAIN-ROLLBACK-'+p.report.originalCode+'.bin',data:p.original},
 {name:'FRAM-pass1.bin',data:p.pass1},{name:'FRAM-pass2.bin',data:p.pass2},
 {name:'manifest.json',data:JSON.stringify(p.report,null,2)}
 ]);
 download('RFL-FT891-private-recovery.zip',zip,'application/zip');saved=true;status('Save the recovery ZIP, then confirm below.');setControls();
};
for (const id of ['saved','ready','confirm','mode']) $(id).oninput=setControls;
$('dry').onclick=async()=>{
 if(retired||busy||session||!prepared||!saved||!$('saved').checked||!$('ready').checked)return;
 busy=true;setControls();$('log').textContent='';report=null;
 try {
  const rollback=$('mode').value==='rollback';
  selected={image:new Uint8Array(rollback?prepared.original:prepared.candidate),hash:rollback?prepared.report.originalMainSha256:prepared.report.candidateMainSha256,code:rollback?prepared.report.originalCode:prepared.report.newCode};
  const port=await navigator.serial.requestPort({filters:[{usbVendorId:0x10c4}]});
  const t=new WebSerialTransport(port);
  session=await openMainSession(t,{target:'main',firmware:selected.image,expected:'main:'+selected.hash,dryRun:true,ui});
  session.onInvalidate(reason=>{session=null;status('Dry run invalidated: '+reason+'. No write is running.');setControls();});
  status('Dry run passed. Connection held open. No erase or write sent.');
 }catch(e){status('STOP: '+e.message);log(e.message);session=null;}
 finally{busy=false;setControls();}
};
$('cancel').onclick=async()=>{if(busy||!session)return;busy=true;const s=session;session=null;await s.close('operator-cancel');status('Closed; no write performed. Fresh programming entry required for next dry run.');busy=false;setControls();};
$('write').onclick=async()=>{
 if(retired||busy||!session?.active||!selected||$('confirm').value!==selected.code||!$('saved').checked)return;
 const s=session;session=null;retired=true;busy=true;setControls();report=null;
 status('MAIN erase/write/readback in progress. KEEP DC AND USB CONNECTED.');
 try{
  await s.continueWrite({target:'main',firmware:selected.image,expected:'main:'+selected.hash,dryRun:false,readback:true,ui});
  requireThat(report?.outcome==='complete'&&report?.matchedBytes===393216,'Full readback not confirmed; stop.');
  status('MAIN fully verified. Only now may power be removed; return rear PGM RIGHT before normal boot. Verify Menu 18-01 shows '+selected.code+'.');
 }catch(e){status('STOP: '+e.message+' — keep DC and USB connected if erase/write may be active. Preserve diagnostics. Do not retry.');log(e.message);}
 finally{busy=false;$('ready').checked=false;$('confirm').value='';setControls();}
};
$('diag').onclick=()=>download('RFL-main-diagnostics.json',JSON.stringify({report,log:$('log').textContent},null,2),'application/json');
window.addEventListener('beforeunload',event=>{if(busy||session){event.preventDefault();event.returnValue='';}});
if(!navigator.serial)log('Web Serial unavailable. Offline verification and recovery export still work; use desktop Edge or Chrome for a later dry run.');
setControls();
