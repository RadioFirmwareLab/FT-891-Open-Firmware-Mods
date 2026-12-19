async function inflateRaw(compressed) {
  if (typeof DecompressionStream !== "function") {
    throw new Error("This browser does not support DecompressionStream('deflate-raw'). Please use a modern browser or load individual .SFL/.bin files.");
  }
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader=stream.getReader(); const chunks=[]; let length=0;
  try { for(;;){ const {done,value}=await reader.read(); if(done)break; length+=value.length; if(length>1024*1024){await reader.cancel(); throw new Error("ZIP inflated size limit");} chunks.push(value); } } finally { reader.releaseLock(); }
  const out=new Uint8Array(length); let off=0; for(const c of chunks){out.set(c,off);off+=c.length;} return out;
}

/**
 * Parse a standard ZIP archive and extract all non-directory entries into a Map<name, Uint8Array>.
 * Supports Stored (method 0) and Deflate (method 8).
 */
export async function extractZipEntries(zipBytes) {
  const bytes = zipBytes instanceof Uint8Array ? zipBytes : new Uint8Array(zipBytes);
  if (bytes.length < 22) {
    throw new Error("File is too small to be a valid ZIP archive");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory (0x06054b50) from EOF
  const minPos = Math.max(0, bytes.length - 65557);
  let eocdPos = -1;
  for (let p = bytes.length - 22; p >= minPos; p--) {
    if (view.getUint32(p, true) === 0x06054b50) {
      const commentLen = view.getUint16(p + 20, true);
      if (p + 22 + commentLen === bytes.length) {
        eocdPos = p;
        break;
      }
    }
  }
  if (eocdPos < 0) {
    throw new Error("Not a valid ZIP archive (End of Central Directory not found)");
  }

  const totalEntries = view.getUint16(eocdPos + 10, true);
  const cdSize = view.getUint32(eocdPos + 12, true);
  const cdOffset = view.getUint32(eocdPos + 16, true);
  if (totalEntries > 100 || totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error("ZIP64 archives are not supported");
  }
  if (cdOffset + cdSize > eocdPos) {
    throw new Error("Corrupt ZIP central directory bounds");
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  const entries = new Map();
  let pos = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > cdOffset + cdSize || view.getUint32(pos, true) !== 0x02014b50) {
      throw new Error("Corrupt ZIP central directory entry");
    }
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const uncompSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOff = view.getUint32(pos + 42, true);

    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/")) continue;
    if ((flags & 1) !== 0) {
      throw new Error(`ZIP entry ${name} is encrypted`);
    }
    if (localOff + 30 > bytes.length || view.getUint32(localOff, true) !== 0x04034b50) {
      throw new Error(`Corrupt local header for ZIP entry ${name}`);
    }
    const localNameLen = view.getUint16(localOff + 26, true);
    const localExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + localNameLen + localExtraLen;
    if (dataStart + compSize > bytes.length) {
      throw new Error(`ZIP entry ${name} exceeds archive bounds`);
    }
    const compSlice = bytes.subarray(dataStart, dataStart + compSize);

    // Only inflate firmware members we care about (or small entries); skip large unrelated PDFs/EXEs
    const baseName = name.split("/").pop().toLowerCase();
    const isFirmwareCandidate =
      baseName.endsWith(".bin") || name === "manifest.json";
    if (!isFirmwareCandidate) continue;
    if (uncompSize > 1024*1024 || entries.has(name)) throw new Error("Unexpected ZIP member size or duplicate name");
    const crcExpected = view.getUint32(pos - (46+nameLen+extraLen+commentLen) + 16, true);

    let out;
    if (method === 0) {
      out = new Uint8Array(compSlice);
    } else if (method === 8) {
      out = await inflateRaw(compSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
    }
    if (out.length !== uncompSize) {
      throw new Error(`ZIP size mismatch for ${name}: expected ${uncompSize}, got ${out.length}`);
    }
    if (crc32Bytes(out) !== crcExpected) throw new Error("ZIP CRC mismatch: "+name);
    entries.set(name, out);
  }

  return entries;
}

// ── Zero-Dependency Client-Side ZIP Writer (PKZIP Store, UTF-8, CRC-32) ──────

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32Bytes(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeDosDateTime(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const year = Math.min(2107, Math.max(1980, d.getUTCFullYear()));
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const seconds = Math.floor(d.getUTCSeconds() / 2);
  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

function sanitizeZipEntryName(rawName) {
  const normalized = String(rawName || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/^\.\//, "");
  if (!normalized || normalized.endsWith("/")) {
    throw new Error(`Invalid ZIP entry name "${rawName}"`);
  }
  const parts = normalized.split("/");
  for (const part of parts) {
    if (!part || part === "." || part === "..") {
      throw new Error(`Unsafe ZIP entry path "${rawName}"`);
    }
  }
  return normalized;
}

/**
 * Create a standards-compliant PKZIP (Store / method 0, CRC-32, UTF-8) archive
 * completely locally with zero external dependencies.
 *
 * @param {Array<{ name: string, data: Uint8Array | string }>} entries
 * @param {{ date?: Date }} [options]
 * @returns {Uint8Array}
 */
export function createZipArchive(entries, { date = new Date() } = {}) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error("createZipArchive: at least one entry is required");
  }
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = encodeDosDateTime(date);
  const seenNames = new Set();

  const prepared = entries.map((entry) => {
    const name = sanitizeZipEntryName(entry?.name);
    if (seenNames.has(name)) {
      throw new Error(`createZipArchive: duplicate entry "${name}"`);
    }
    seenNames.add(name);
    const nameBytes = encoder.encode(name);
    const dataBytes =
      entry.data instanceof Uint8Array
        ? entry.data
        : typeof entry.data === "string"
          ? encoder.encode(entry.data)
          : new Uint8Array(entry.data || 0);
    const crc = crc32Bytes(dataBytes);
    return { name, nameBytes, dataBytes, crc };
  });

  let localTotal = 0;
  let centralTotal = 0;
  for (const item of prepared) {
    localTotal += 30 + item.nameBytes.length + item.dataBytes.length;
    centralTotal += 46 + item.nameBytes.length;
  }
  const totalSize = localTotal + centralTotal + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  let offset = 0;
  const offsets = [];
  for (const item of prepared) {
    offsets.push(offset);
    // Local file header
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true); // version needed (2.0)
    view.setUint16(offset + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(offset + 8, 0, true); // method 0 (store)
    view.setUint16(offset + 10, dosTime, true);
    view.setUint16(offset + 12, dosDate, true);
    view.setUint32(offset + 14, item.crc, true);
    view.setUint32(offset + 18, item.dataBytes.length, true);
    view.setUint32(offset + 22, item.dataBytes.length, true);
    view.setUint16(offset + 26, item.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true); // extra len
    out.set(item.nameBytes, offset + 30);
    out.set(item.dataBytes, offset + 30 + item.nameBytes.length);
    offset += 30 + item.nameBytes.length + item.dataBytes.length;
  }

  const centralStart = offset;
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    // Central directory header
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true); // version made by
    view.setUint16(offset + 6, 20, true); // version needed
    view.setUint16(offset + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(offset + 10, 0, true); // store
    view.setUint16(offset + 12, dosTime, true);
    view.setUint16(offset + 14, dosDate, true);
    view.setUint32(offset + 16, item.crc, true);
    view.setUint32(offset + 20, item.dataBytes.length, true);
    view.setUint32(offset + 24, item.dataBytes.length, true);
    view.setUint16(offset + 28, item.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true); // extra len
    view.setUint16(offset + 32, 0, true); // comment len
    view.setUint16(offset + 34, 0, true); // disk start
    view.setUint16(offset + 36, 0, true); // internal attrs
    view.setUint32(offset + 38, 0, true); // external attrs
    view.setUint32(offset + 42, offsets[i], true); // local header offset
    out.set(item.nameBytes, offset + 46);
    offset += 46 + item.nameBytes.length;
  }

  // End of central directory record
  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, centralTotal, true);
  view.setUint32(offset + 16, centralStart, true);
  view.setUint16(offset + 20, 0, true);
  return out;
}
