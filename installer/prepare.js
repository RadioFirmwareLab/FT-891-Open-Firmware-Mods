// RFL: offline exact-build verifier, replacement and recovery packager.
// No serial access in this module.
function requireThat(ok, message) { if (!ok) throw new Error(message); }
function ascii(bytes) { return new TextDecoder().decode(bytes); }
function normalizedMain(image,plan) {
  const copy = new Uint8Array(image);
  for (const [off,len] of plan.identitySlots) copy.fill(0,off,off+len);
  return copy;
}
async function prepareArchive(entries,plan,backupEntries=entries) {
  const manifestBytes=entries.get("manifest.json");
  requireThat(manifestBytes,"Original installer manifest.json is missing. Select the complete installer archive, not the stock update ZIP.");
  const manifest=JSON.parse(ascii(manifestBytes));
  requireThat(manifest.buildCode===plan.originalCode && manifest.customPatchesIncluded!==true,"Wrong original build code.");
  const mainMeta=manifest.boards?.main;
  requireThat(mainMeta?.file && mainMeta?.resultSha256,"MAIN is absent from the original installer archive.");
  const original=entries.get(mainMeta.file);
  requireThat(original?.length===393216 && new DataView(original.buffer,original.byteOffset,4).getUint32(0)===0x7c8,"Incorrect MAIN image size or vector.");
  const originalHash=await sha256hex(original);
  requireThat(originalHash===mainMeta.resultSha256,"Original MAIN manifest SHA-256 mismatch.");
  requireThat(ascii(original.slice(0x43000,0x4300a))===plan.originalCode,"Original MAIN identity does not match.");
  requireThat(await sha256hex(normalizedMain(original,plan))===plan.originalNormalizedMainSha256,"MAIN differs from the exact known distribution-8 build. Stop.");
  // PANEL need not be present if the original installer omitted it; if present verify it.
  if (manifest.boards?.panel) {
    const info=manifest.boards.panel;
    const panel=entries.get(info.file);
    requireThat(panel?.length===393216 && await sha256hex(panel)===plan.originalPanelSha256 && info.resultSha256===plan.originalPanelSha256,"Original PANEL differs from expected build. Stop.");
  }
  const backupManifest=JSON.parse(ascii(backupEntries.get("manifest.json")||new Uint8Array()));
  const backup=backupManifest.radioBackup;
  requireThat(backup?.passCount===2 && backup.verification==="complete-2pass" && backup.files?.length===2 && backup.files[0]!==backup.files[1],"Two-pass FRAM backup not found. Select the separate backup ZIP if needed.");
  const pass1=backupEntries.get(backup.files[0]), pass2=backupEntries.get(backup.files[1]);
  requireThat(pass1?.length===32768 && pass2?.length===32768 && backup.size===32768,"FRAM backup is not 32 KiB per pass.");
  const backupHash=await sha256hex(pass1);
  requireThat(backupHash===backup.sha256 && await sha256hex(pass2)===backupHash,"FRAM backup passes do not match the saved digest.");
  const candidate=new Uint8Array(original);
  const occupied=new Set();
  for(const {offset,hex} of plan.regions) {
    const data=hexToBytes(hex);
    requireThat(Number.isInteger(offset)&&offset>=0&&offset+data.length<=candidate.length,"Patch region out of range.");
    for(let n=offset;n<offset+data.length;n++){ requireThat(!occupied.has(n),"Patch regions overlap."); occupied.add(n); }
    candidate.set(data,offset);
  }
  const candidateHash=await sha256hex(candidate);
  requireThat(candidateHash===plan.candidateMainSha256,"Final candidate SHA-256 mismatch.");
  requireThat(ascii(candidate.slice(0x43000,0x4300a))===plan.identity.code,"Candidate identity mismatch.");
  const report={status:"offline-verified; experimental single-unit hardware evidence",target:"MAIN only",originalCode:plan.originalCode,newCode:plan.identity.code,originalMainSha256:originalHash,candidateMainSha256:candidateHash,backupSha256:backupHash,sourcePatchSha256:plan.sourcePatchSha256,sources:plan.sources,panelChanged:false,dspChanged:false,originalManifest:manifest};
  return {original:new Uint8Array(original),candidate,pass1:new Uint8Array(pass1),pass2:new Uint8Array(pass2),report};
}
