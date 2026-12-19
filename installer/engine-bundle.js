// util.js — small shared helpers.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const hex = (b) => b.toString(16).padStart(2, '0').toUpperCase();

const hexSpace = (arr) => Array.from(arr, hex).join(' ');

// patch.js — apply a JSON firmware patch to a raw 0x60000 image, with SHA-256
// verification. Port of the apply path in ft891patch.
//
// Patch schema (cave/ft891_voltmeter.patch.json):
//   { id?, name, version, note, requires?: string[], conflicts?: string[],
//     targets: { main: Target, panel: Target, ... } }
//   Target = { base_name, base_size, base_sha256, result_sha256,
//              regions: [ { offset: "0x1c883", hex: "09...", expect?: "aa..." }, ... ] }
// A region carries only the mod author's replacement bytes — no Yaesu code.
//
// Every patch pins the original image hash. Later patches also check each
// region against the running image. No two regions can write the same byte.

/** SHA-256 of a byte array as lowercase hex (Web Crypto; needs a secure context). */
async function sha256hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Parse a hex string ("09f14a") into a Uint8Array. */
function hexToBytes(hex) {
  if (typeof hex !== 'string' || !/^(?:[a-fA-F0-9]{2})+$/.test(hex.trim()))
    throw new Error('expected complete hexadecimal bytes');
  const s = hex.trim();
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}


// transport.js — Web Serial transport for the FT-891 flasher.
//
// Wraps a SerialPort with a background read pump so readExactly() can time out
// without abandoning a pending read() (validated in the phase-1 smoke test).
// The flasher talks only to this interface, so a WebUSB CP210x backend could be
// dropped in later with the same shape: open / send / readExactly / clearInput
// / reopen / close.
//
// Match YFSW023's 8-N-2 host framing. This can't pace the PANEL boot
// ROM's replies to MAIN, which relays them over a separate SCI link.


const LINE = { dataBits: 8, stopBits: 2, parity: 'none', flowControl: 'none' };

class WebSerialTransport {
  /** @param {SerialPort} port a port from navigator.serial.requestPort() */
  constructor(port) {
    this.port = port;
    // A disconnect permanently retires this session, including during the
    // close/open interval Web Serial requires for the baud change.
    this._disconnect = () => {
      this._lost = new Error('Serial port disconnected');
      this._waiter?.();
      this._fireIdle('disconnect', this._lost);
    };
    this._reader = null;
    this._writer = null;
    this._pumping = false;
    this.buf = new Uint8Array(0);
    this._waiter = null;
    this._idleWatcher = null;
  }

  async open(baud) {
    this.port.addEventListener?.('disconnect', this._disconnect);
    if (this._lost) throw this._lost;
    await this.port.open({ baudRate: baud, ...LINE });
    this._start();
  }

  _start() {
    if (this._lost) throw this._lost;
    this._readError = null;
    this.buf = new Uint8Array(0);
    this._waiter = null;
    this._writer = this.port.writable.getWriter();
    this._reader = this.port.readable.getReader();
    this._pumping = true;
    this._pump();
  }

  async _pump() {
    try {
      while (this._pumping) {
        const { value, done } = await this._reader.read();
        if (done) throw new Error('serial input closed');
        if (value && value.length) {
          const m = new Uint8Array(this.buf.length + value.length);
          m.set(this.buf); m.set(value, this.buf.length); this.buf = m;
          if (this._waiter) this._waiter();
          else if (this._idleWatcher) this._fireIdle('unexpected-input', new Error('Unexpected serial input while idle'));
        }
      }
    } catch (err) {
      if (this._pumping) {
        this._readError = err;
        if (this._waiter) this._waiter();
        this._fireIdle('read-error', err);
      }
    }
  }

  /** Monitor an open, idle session for disconnect, stream close, or stray bytes. */
  watchIdle(fn) {
    this._idleWatcher = typeof fn === 'function' ? fn : null;
    if (!this._idleWatcher) return;
    if (this._lost) this._fireIdle('disconnect', this._lost);
    else if (this._readError) this._fireIdle('read-error', this._readError);
    else if (!this._pumping) this._fireIdle('closed', new Error('Serial transport closed'));
    else if (this.buf.length) this._fireIdle('unexpected-input', new Error('Unexpected serial input while idle'));
  }

  _fireIdle(reason, err) {
    const fn = this._idleWatcher;
    if (!fn) return;
    this._idleWatcher = null;
    try { fn(reason, err); } catch (_) {}
  }

  isOpen() {
    return Boolean(this._pumping && !this._lost && !this._readError);
  }

  async send(bytes) {
    if (this._lost || this._readError) throw this._lost || this._readError;
    await this._writer.write(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes));
  }

  assertNoInput() {
    if (this._lost || this._readError) throw this._lost || this._readError;
    if (this.buf.length) throw new Error('Unexpected extra serial input');
  }

  clearInput() { this.buf = new Uint8Array(0); }

  /** Read exactly n bytes within timeoutMs; Uint8Array, or null on timeout. */
  async readExactly(n, timeoutMs) {
    const deadline = performance.now() + timeoutMs;
    while (this.buf.length < n) {
      if (this._lost || this._readError) throw this._lost || this._readError;
      const rem = deadline - performance.now();
      if (rem <= 0) break;
      await new Promise((res) => {
        const wake = () => {
          clearTimeout(timer);
          this._waiter = null;
          res();
        };
        const timer = setTimeout(wake, rem);
        this._waiter = wake;
      });
    }
    if (this._lost) throw this._lost;
    if (this.buf.length < n) return null;
    const out = this.buf.slice(0, n);
    this.buf = this.buf.slice(n);
    return out;
  }

  /** Read up to max bytes with a short timeout (diagnostics only). */
  async drainTail(max, timeoutMs) {
    const r = await this.readExactly(max, timeoutMs);
    if (r) return r;
    const out = this.buf.slice(0, max);
    this.buf = this.buf.slice(out.length);
    return out;
  }

  async _teardown() {
    this._idleWatcher = null;
    this._pumping = false;
    try { if (this._writer) this._writer.releaseLock(); } catch (_) {}
    try { await this._reader.cancel(); } catch (_) {}
    try { this._reader.releaseLock(); } catch (_) {}
    this._writer = null;
    this._reader = null;
  }

  /** Close and reopen the same port at a new baud (the step-6 baud switch). */
  async reopen(baud) {
    await this._teardown();
    await this.port.close();
    await sleep(50);
    if (this._lost || this._readError) throw this._lost || this._readError;
    await this.port.open({ baudRate: baud, ...LINE });
    this._start();
  }

  // A hosted PANEL write is not settled until cleanup finishes. Keep the
  // disconnect listener through close; don't turn a failed close into success.
  async closeChecked() {
    try {
      this.assertNoInput();
      await this._teardown();
      await this.port.close();
      this.assertNoInput();
    } finally {
      this.port.removeEventListener?.('disconnect', this._disconnect);
    }
  }

  async close() {
    this.port.removeEventListener?.('disconnect', this._disconnect);
    await this._teardown();
    try { await this.port.close(); } catch (_) {}
  }
}

// flash.js — FT-891 firmware writer state machine (MAIN / PANEL / DSP).
//
// Port of ft891flash (Go), which was reverse-engineered from YFSW023.exe. Drives
// a Transport (see transport.js). No EINTR concerns here — that was a native
// signal issue; the browser has none. Pacing comes from ACK-gating, as before.
//
// UI hooks (all optional): ui.log(msg, level) with level 'ok'|'err'|'dim';
// ui.progress(fraction 0..1, detail); ui.diagnostics(report) after MCU attempts.


const FIRMWARE_SIZE = 0x60000; // 384 KB (MAIN and PANEL)
const BLOCK_SIZE = 128;
const XFER_CMD = 0x50;
const XFER_ACK = 0x06;

const PROGRAM_BAUD = { main: 57600, panel: 19200 };
const DSP_BAUD = 38400, DSP_SYNC = 0x07, DSP_BLOCK = 1024, DSP_ACK = 0x06;

const SUPPORTED_DEVICE = '4C03R5F61653R'; // SCI device code + boot product, not a board ID
const PKT_ECHO_MODEL = [0x10, 0x04, 0x34, 0x43, 0x30, 0x33, 0x12];
const PKT_SEGMENT_SEL = [0x11, 0x01, 0x00, 0xee];
const PKT_CONFIG = {
  main:  [0x3f, 0x07, 0x02, 0x40, 0x04, 0x56, 0x02, 0x04, 0x02, 0x16],
  panel: [0x3f, 0x07, 0x00, 0xc0, 0x04, 0x56, 0x02, 0x04, 0x02, 0x98],
};

const ENTRY = {
  main:  'rear PGM slide switch LEFT, supply ON (blank display, do NOT press POWER)',
  panel: 'supply ON while holding [PWR/LOCK]+[BAND]+[FAST] (TX/BUSY LED orange)',
  dsp:   'PGM switch RIGHT; hold [PWR/LOCK]+[F]+[C] at power-on ("DSP WRITE MODE")',
};

/** Two's-complement sum-to-zero checksum: (-sum) & 0xFF. */
function checksum(body) {
  let sum = 0;
  for (const b of body) sum += b;
  return (-sum) & 0xff;
}

function byteSum(data) {
  return data.reduce((sum, b) => sum + b, 0) >>> 0;
}

function checkReply(r, marker, label) {
  if (r[0] !== marker || r[1] !== r.length - 3 || checksum(r) !== 0)
    throw new Error(label + ': invalid reply header or checksum: ' + hexSpace(r));
}

function validateImage(data, target) {
  if (data.length !== FIRMWARE_SIZE) throw new Error('invalid firmware size: ' + data.length);
  const vector = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0);
  const expected = { main: 0x7c8, panel: 0x10f6 }[target];
  if (vector !== expected)
    throw new Error(`unsupported ${target} reset vector 0x${vector.toString(16)}`);
}

function validateDSP(data) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const word = (off) => view.getUint32(off, true);
  if (data.length <= 12 || word(0) !== data.length) throw new Error('invalid DSP .dat length');
  if (word(4) !== byteSum(data.subarray(8))) throw new Error('DSP .dat checksum mismatch');
  const entry = word(8);
  let loaded = false;
  for (let off = 12; off + 4 <= data.length;) {
    const size = word(off);
    if (size === 0) {
      if (off + 4 !== data.length || !entry || entry === 0xffffffff || !loaded)
        throw new Error('invalid DSP entry point or terminator');
      return;
    }
    if (off + 8 + size > data.length) throw new Error('truncated DSP section');
    const addr = word(off + 4);
    if (entry >= addr && entry < addr + size) loaded = true;
    off += 8 + size;
  }
  throw new Error('missing DSP terminator');
}

// Snapshot the final composition before any asynchronous work. The bytes we
// hash are the same private copy sent to the writer and compared on readback.
async function prepareImage(target, opts, report) {
  const { firmware, expected = '', dryRun, readback } = opts;
  const ui = makeUI(opts.ui);
  if (readback && (dryRun || target === 'dsp'))
    throw new Error('Readback requires a real MAIN or PANEL write');
  if (!firmware) {
    if (!dryRun || expected !== '') throw new Error('Firmware required for image verification');
    ui.log('Handshake only: no image supplied or checked.', 'dim');
    return;
  }
  // Constructing a view over an ArrayBuffer would let the caller mutate
  // the image after the digest check. Only accept byte arrays and copy them.
  if (!(firmware instanceof Uint8Array)) throw new Error('Firmware must be a Uint8Array');
  const image = new Uint8Array(firmware);
  if (target === 'dsp') validateDSP(image);
  else validateImage(image, target);
  const digest = await sha256hex(image);
  const actual = target + ':' + digest;
  if (expected !== '' && expected.toLowerCase() !== actual)
    throw new Error('Target or SHA-256 mismatch: got ' + actual + '; expected BOARD:SHA256 for the final image');
  if (report) {
    report.imageSha256 = digest;
    report.digestPinned = expected !== '';
  }
  ui.log(expected ? 'Prepared image matches trusted SHA-256: ' + actual :
    'Prepared image ' + actual + ' (no trusted digest supplied)', expected ? 'ok' : 'dim');
  return image;
}

function makeUI(ui = {}) {
  return {
    log: ui.log || (() => {}),
    progress: ui.progress || (() => {}),
  };
}

async function expectAck(t, ctx, timeoutMs = 500) {
  const r = await t.readExactly(1, timeoutMs);
  if (!r) throw new Error(`${ctx}: timeout waiting for ACK`);
  if (r[0] !== 0x06) throw new Error(`${ctx}: expected 0x06, got 0x${hex(r[0])}`);
}

// ---- MAIN / PANEL steps ----------------------------------------------------

async function step0Sync(t, target, ui) {
  ui.log('Step 0: sync at 19200 baud', 'dim');
  t.clearInput();
  let got = false;
  for (let i = 0; i < 20; i++) {
    await t.send([0x00]);
    const r = await t.readExactly(1, 20);
    if (r) {
      if (r[0] !== 0) throw new Error('Unexpected sync response');
      t.clearInput(); got = true; break;
    }
  }
  if (!got)
    throw new Error(`no response at 19200 — radio not in a fresh programming state. ` +
      `Power-cycle: supply OFF ~10 s, then ${ENTRY[target]}, then retry`);
  await sleep(100);
  await t.send([0x55]);
  const r = await t.readExactly(1, 1000);
  const got2 = r ? `0x${hex(r[0])}` : 'timeout';
  if (!r || r[0] !== 0xe6)
    throw new Error(`sync failed: expected 0xE6, got ${got2}. Power-cycle and retry`);
  ui.log('  sync OK (0xE6)', 'ok');
}

async function step1ModelId(t, ui) {
  await sleep(10); await t.send([0x20]); await sleep(2);
  const r = await t.readExactly(18, 500);
  if (!r) throw new Error('model ID query: timeout');
  checkReply(r, 0x30, 'model ID');
  if (r.length !== 18 || r[2] !== 1 || r[3] !== 13 || r.slice(4, 17).some(b => b < 32 || b > 126))
    throw new Error('invalid device count, length or product');
  const device = String.fromCharCode(...r.slice(4, 17));
  if (device !== SUPPORTED_DEVICE) throw new Error('Unexpected device; expected ' + SUPPORTED_DEVICE);
  ui.log('  device: ' + device + ' (MCU, not a radio or board ID)', 'dim');
  return device;
}

// REJ09B0413-0200 pp. 1081–82. Inquiry only, before any selections or erase.
// Support exactly one contiguous area. Never size a read from a device reply.
async function checkUserMat(t, ui, report) {
  await sleep(10); await t.send([0x25]); await sleep(2);
  const r = await t.readExactly(12, 500);
  if (!r || r.length !== 12) throw new Error('User MAT inquiry: timeout or truncated reply');
  checkReply(r, 0x35, 'User MAT inquiry');
  if (r[2] !== 1) throw new Error('expected one User MAT area');
  const view = new DataView(r.buffer, r.byteOffset, r.byteLength);
  const first = view.getUint32(3), last = view.getUint32(7);
  const area = 'User MAT 0x' + first.toString(16) + '..0x' + last.toString(16) + ' inclusive';
  report.userMat = { first, last };
  ui.log('  ' + area, 'dim');
  if (!report.eraseMapRequested) {
    if (first !== 0 || last !== FIRMWARE_SIZE - 1)
      throw new Error('Unsupported geometry: ' + area + '; stopped before erase');
    return;
  }
  if (first !== 0 || (last !== FIRMWARE_SIZE - 1 && (report.strictMap || last !== 0x7ffff)))
    throw new Error('Unsupported geometry: ' + area + '; stopped before erase');
  report.phase = 'erase-map';
  await inspectBlocks(t, ui, report);
  if (report.strictMap && (report.blockLengthBytes !== 2 || report.mapReply.receivedBytes !== 117))
    throw new Error('Expected a 117-byte erase map with a two-byte length');
  if (last !== FIRMWARE_SIZE - 1 || report.eraseBlocks.length !== 14)
    throw new Error('Unsupported geometry: ' + area + '; stopped before erase');
  let next = 0;
  for (const [i, block] of report.eraseBlocks.entries()) {
    const length = i < 8 ? 4096 : i === 8 ? 32768 : 65536; // Fig. 24.4(1)
    if (block.first !== next || block.last !== next + length - 1)
      throw new Error('Unexpected erase block ' + i + '; stopped before erase');
    next += length;
  }
  report.mapValidated = true;
}

// REJ09B0413-0200 pp. 1073–74, 1082 disagree on length width. All
// 165x maps fit in 1 + 24*8 bytes. Observe leading zeros, never re-probe.
async function inspectBlocks(t, ui, report) {
  await sleep(10); await t.send([0x26]);
  const start = performance.now();
  const stats = report.mapReply = { receivedBytes: 0, firstMs: 0, lastMs: 0 };
  // readExactly leaves a partial body buffered on timeout. Count single
  // bytes for this small, bounded frame only. Times are host consumption,
  // not USB chunk boundaries or UART timings.
  const read = async n => {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const remaining = start + 500 - performance.now();
      const part = remaining > 0 && await t.readExactly(1, remaining);
      const elapsed = performance.now() - start;
      if (part?.length === 1) {
        out[i] = part[0];
        if (stats.receivedBytes === 0) stats.firstMs = Math.round(elapsed);
        stats.receivedBytes++;
        stats.lastMs = Math.round(elapsed);
      }
      if (part?.length !== 1 || elapsed >= 500)
        throw new Error('Erase map timeout or truncated reply; stop and use a fresh entry for any further inquiry');
    }
    return out;
  };
  try {
    await readBlocks(read, stats, report);
  } finally {
    stats.elapsedMs = Math.round(performance.now() - start);
    const expected = stats.expectedBytes ? '/' + stats.expectedBytes : '';
    ui.log('  Erase map reply: ' + stats.receivedBytes + expected + ' bytes in ' + stats.elapsedMs + ' ms', 'dim');
  }
  ui.log('  Erase map: ' + report.eraseBlocks.length + ' blocks (' + report.blockLengthBytes + '-byte length)', 'dim');
}

async function readBlocks(read, stats, report) {
  let [marker, size] = await read(2);
  if (marker !== 0x36) throw new Error('Unexpected erase map marker');
  let width = 1;
  while (size === 0 && width < 3) {
    width++;
    [size] = await read(1);
  }
  if (size < 9 || size > 193 || (size - 1) % 8) throw new Error('Invalid erase map length');
  stats.expectedBytes = width + size + 2;
  const body = await read(size + 1);
  if (size !== 1 + body[0] * 8 || checksum([marker, size, ...body]))
    throw new Error('Invalid erase block count or checksum');
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  report.blockLengthBytes = width;
  report.eraseBlocks = Array.from({ length: body[0] }, (_, i) => ({
    first: view.getUint32(1 + 8 * i), last: view.getUint32(5 + 8 * i),
  }));
}

async function step2Readiness(t, ui, report) {
  await sleep(10); await t.send([0x27]); await sleep(2);
  const r = await t.readExactly(5, 500);
  if (!r || r.length !== 5) throw new Error('readiness query: timeout or truncated reply');
  checkReply(r, 0x37, 'readiness');
  report.unitBytes = r[2] * 256 + r[3];
  ui.log('  Programming unit: ' + report.unitBytes + ' bytes', 'dim');
  if (report.unitBytes !== BLOCK_SIZE) throw new Error('Unsupported programming unit');
}

async function sendPacketAck(t, packet, ctx, ui) {
  await sleep(10); await t.send(packet); await sleep(2);
  await expectAck(t, ctx);
  ui.log(`  ${ctx} ACK`, 'ok');
}

async function step6BaudSwitch(t, target, ui, keepOpen) {
  const baud = PROGRAM_BAUD[target];
  ui.log(`Step 6: switch to ${baud} baud`, 'dim');
  // Full PANEL stays at 19200. Reopening would invalidate its witness.
  if (!keepOpen) await t.reopen(baud);
  await sleep(50);
  await t.send([0x06]); await sleep(2);
  await expectAck(t, 'baud-rate echo');
  ui.log(`  now at ${baud} baud`, 'ok');
}

// REJ09B0413-0200, Table 29.14: 9 s maximum for 384 KiB at 25 C, plus relay margin.
const ERASE_TIMEOUT_MS = 15000;

async function step7Erase(t, ui, report) {
  ui.log('Step 7: erase flash (waiting up to 15 s for ACK; keep power on) ...', 'dim');
  const uncertain = (reason, cause) => new Error('Erase completion unknown (' + reason + '). ' +
    "Keep power on; do not retry while erase may be active. Once idle, follow Yaesu's recovery procedure for this board.", { cause });
  let r;
  try {
    report.eraseAttempted = true; // a failing send can still reach the radio
    await t.send([0x40]); await sleep(2);
    r = await t.readExactly(1, ERASE_TIMEOUT_MS);
  } catch (err) {
    throw uncertain('serial I/O failure', err);
  }
  if (!r) throw uncertain('ACK timeout');
  if (r[0] === 0xc0)
    throw new Error("Radio reported an erase error (0xC0); once idle, follow Yaesu's recovery procedure for this board.");
  if (r[0] === 0x15 || r[0] === 0x80) throw new Error('Erase command rejected (0x' + hex(r[0]) + ')');
  if (r[0] !== 0x06) throw uncertain('unexpected reply 0x' + hex(r[0]));
  report.eraseAck = true;
  ui.log('  erase OK', 'ok');
}

async function pollStatus(t, label, ui, report) {
  await sleep(10); await t.send([0x4f]); await sleep(2);
  const r = await t.readExactly(5, 500);
  if (!r || r.length !== 5) throw new Error(`status poll ${label}: timeout or truncated reply`);
  checkReply(r, 0x5f, 'status poll ' + label);
  report.status.push({ state: r[2], error: r[3] });
  if (r[3] !== 0x00) throw new Error(`status poll ${label}: error code 0x${hex(r[3])}`);
  if (report.strictMap && r[2] !== 0) throw new Error(`status poll ${label}: unexpected PANEL state`);
  ui.log(`  status ${label} OK (${hexSpace(r)})`, 'ok');
}

async function redirectable(t, cmd, redirect, ctx, ui) {
  await sleep(10); await t.send([cmd]); await sleep(2);
  const r = await t.readExactly(1, 500);
  if (!r) throw new Error(`${ctx}: timeout`);
  if (r[0] === redirect) {
    const sub = await t.readExactly(1, 100);
    throw new Error(`${ctx}: redirect 0x${hex(redirect)} n=0x${sub ? hex(sub[0]) : '??'}`);
  }
  if (r[0] !== 0x06) throw new Error(`${ctx}: unexpected 0x${hex(r[0])}`);
  ui.log(`  ${ctx} ACK`, 'ok');
}

async function transfer(t, firmware, ui, report) {
  const total = Math.floor(firmware.length / BLOCK_SIZE);
  ui.log(`Step 12: data transfer — ${total} × ${BLOCK_SIZE} B blocks`, 'dim');
  for (let i = 0; i < total; i++) {
    const addr = i * BLOCK_SIZE;
    const body = new Uint8Array(5 + BLOCK_SIZE);
    body[0] = XFER_CMD;
    body[1] = (addr >>> 24) & 0xff; body[2] = (addr >>> 16) & 0xff;
    body[3] = (addr >>> 8) & 0xff;  body[4] = addr & 0xff;
    body.set(firmware.subarray(addr, addr + BLOCK_SIZE), 5);
    const pkt = new Uint8Array(body.length + 1);
    pkt.set(body); pkt[pkt.length - 1] = checksum(body);
    await t.send(pkt);

    const r = await t.readExactly(1, 10000);
    if (!r || r[0] !== XFER_ACK) {
      const got = r ? `0x${hex(r[0])}` : 'timeout';
      const tail = await t.drainTail(16, 200);
      const hint = tail.length ? `; late bytes: ${hexSpace(tail)}` : '; nothing further';
      throw new Error(`block ${i + 1}/${total} (addr 0x${addr.toString(16).toUpperCase().padStart(5, '0')}): no ACK (${got})${hint}`);
    }
    report.blockAcks++;
    if ((i + 1) % 32 === 0 || i === total - 1)
      ui.progress((i + 1) / total, `addr 0x${(addr + BLOCK_SIZE).toString(16).toUpperCase().padStart(5, '0')}`);
  }

  // End-of-transfer marker: address 0xFFFFFFFF, no data.
  const end = [XFER_CMD, 0xff, 0xff, 0xff, 0xff];
  report.phase = 'end-marker';
  await t.send([...end, checksum(end)]);
  await expectAck(t, 'end-of-transfer', 10000);
  report.endAck = true;
}

async function completion(t) {
  await sleep(10); await t.send([0x4b]); await sleep(2);
  const r = await t.readExactly(7, 500);
  if (!r || r.length !== 7) throw new Error('completion poll: timeout or truncated reply');
  checkReply(r, 0x5b, 'User MAT sum check');
  return new DataView(r.buffer, r.byteOffset, r.byteLength).getUint32(2);
}

// REJ09B0413-0200 p. 1095. Same-session verification only, never a
// standalone read: entering the programming state would erase the image.
async function verifyReadback(t, firmware, ui, report) {
  const size = report.readBytes ?? 1024;
  ui.log('Experimental User MAT readback; keep power on until complete.', 'dim');
  for (let addr = 0; addr < FIRMWARE_SIZE; addr += size) {
    const request = Uint8Array.of(0x52, 9, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    const view = new DataView(request.buffer);
    view.setUint32(3, addr);
    view.setUint32(7, size);
    request[11] = checksum(request);
    try {
      await t.send(request);
      // Share one timeout across all parts. A 1 KiB reply at 19200 baud
      // takes about 0.6 s. Never use the received count for allocation.
      const deadline = performance.now() + 3000;
      const read = async (n) => {
        const remaining = deadline - performance.now();
        const bytes = remaining > 0 && await t.readExactly(n, remaining);
        if (!bytes || bytes.length !== n || (report.strictMap && performance.now() >= deadline))
          throw new Error('timeout or truncated read reply');
        return bytes;
      };
      const marker = await read(1);
      if (marker[0] !== 0x52) throw new Error('memory read rejected or unsupported (0x' + hex(marker[0]) + ')');
      const count = await read(4);
      if (new DataView(count.buffer, count.byteOffset, 4).getUint32(0) !== size)
        throw new Error('invalid read count');
      const body = await read(size + 1);
      if ((checksum(marker) + checksum(count) + checksum(body)) & 0xff)
        throw new Error('bad read reply checksum');
      for (let i = 0; i < size; i++) {
        if (body[i] !== firmware[addr + i]) {
          report.matchedBytes = report.mismatchOffset = addr + i;
          throw new Error('flash data mismatch at 0x' + (addr + i).toString(16));
        }
      }
      report.matchedBytes = addr + size;
    } catch (err) {
      throw new Error('Readback failed at 0x' +
        addr.toString(16) + ': ' + err.message, { cause: err });
    }
    ui.progress((addr + size) / FIRMWARE_SIZE, 'readback: ' + (addr + size) + ' bytes');
  }
}

async function verifyProgrammed(t, firmware, ui, report) {
  // A malformed completion is terminal. A well-framed total, even if different,
  // leaves the same session usable for the requested byte comparison (study issue 190).
  report.phase = 'completion';
  const reported = await completion(t);
  report.reportedSum = reported;
  const raw = report.rawSum;
  report.sumDelta = reported - raw;
  const hex32 = n => '0x' + n.toString(16).padStart(8, '0');
  const sums = 'User MAT ' + hex32(reported) + ', raw image ' + hex32(raw) +
    ', expected ' + hex32(report.expectedSum) + ' (' + report.sumRule + ')';
  ui.log('  ' + sums, 'dim');
  if (report.verification === 'checksum') {
    if ((await t.drainTail(1, 20)).length) throw new Error('Unexpected data after PANEL checksum');
    report.phase = 'verification';
    if (reported !== report.expectedSum)
      throw new Error('User MAT sum mismatch: ' + sums + '. Verification unresolved; stop. Do not retry or advance boards.');
    ui.log('PANEL programmed · checksum matched (no byte readback).', 'ok');
    return;
  }
  if (report.target === 'panel' && reported !== report.expectedSum)
    throw new Error('User MAT sum mismatch: ' + sums + '. Stop; do not retry or change verification.');
  report.phase = 'readback';
  const start = performance.now();
  try {
    await verifyReadback(t, firmware, ui, report);
  } catch (err) {
    throw new Error(sums + '; ' + err.message, { cause: err });
  } finally {
    report.readbackMs = Math.round(performance.now() - start);
  }
  if (report.target === 'panel') {
    if (report.matchedBytes !== FIRMWARE_SIZE || (await t.drainTail(1, 20)).length)
      throw new Error('Incomplete or unexpected data after PANEL readback');
    t.assertNoInput();
  }
  report.phase = 'verification';
  const result = 'Readback matched all 384 KiB byte for byte.';
  if (reported !== report.expectedSum)
    throw new Error(result + ' User MAT sum mismatch: ' + sums + '. Verification unresolved; stop. Do not retry or advance boards.');
  ui.log(result, 'ok');
}

/**
 * Flash MAIN or PANEL firmware.
 * @param {import('./transport.js').WebSerialTransport} t
 * @param {{target:'main'|'panel', firmware?:Uint8Array, dryRun?:boolean, expected?:string, readback?:boolean, ui?:object}} opts
 */
async function flashFirmware(t, opts) {
  return flashMcu(t, opts);
}

// An independent, terminal operation. No image, writer options, selection,
// reopening, or continuation token. Only the initial sync zeros can repeat.
async function inspectPanelMap(t, { ui = {} } = {}) {
  const report = { schema: 1, target: 'panel', verification: 'map-only', dryRun: true,
    readback: false, eraseAttempted: false, strictMap: true, eraseMapRequested: true,
    phase: 'sync', outcome: 'stopped' };
  const sequence = [0x55, 0x20, 0x27, 0x25, 0x26];
  let probes = 0, next = 0;
  const port = {
    clearInput: () => t.assertNoInput(),
    send(bytes) {
      t.assertNoInput();
      if (bytes.length !== 1) throw new Error('Not a single boot inquiry');
      if (next === 0 && bytes[0] === 0 && probes < 20) probes++;
      else if (probes && next < sequence.length && bytes[0] === sequence[next]) next++;
      else throw new Error('Unexpected boot inquiry');
      return t.send(bytes);
    },
    readExactly: (n, timeout) => t.readExactly(n, timeout),
  };
  const started = performance.now();
  try {
    await t.open(19200);
    await inquire(port, 'panel', makeUI(ui), report);
    if (!report.mapValidated || next !== sequence.length || (await t.drainTail(1, 20)).length)
      throw new Error('Incomplete inquiry or trailing data');
    t.assertNoInput();
    report.outcome = 'inquiries-complete';
    return report;
  } catch (cause) {
    // The underlying protocol/driver exception can contain raw replies.
    throw new Error('PANEL inquiry stopped at ' + report.phase + '. No selection or write.', { cause });
  } finally {
    report.elapsedMs = Math.round(performance.now() - started);
    try { ui.diagnostics?.(report); } catch { /* independent of the result */ }
  }
}

async function inquireState2(t, ui, report) {
  report.baud = 19200;
  report.phase = 'device';
  report.device = await step1ModelId(t, ui);
  report.phase = 'programming-unit';
  await step2Readiness(t, ui, report);
  report.phase = 'user-mat';
  await checkUserMat(t, ui, report);
}

async function inquire(t, target, ui, report) {
  await step0Sync(t, target, ui);
  await inquireState2(t, ui, report);
}

function applyImageMetadata(firmware, report) {
  if (!firmware) return;
  report.imageBytes = firmware.length;
  report.vector = new DataView(firmware.buffer).getUint32(0);
  report.rawSum = byteSum(firmware);
  // YFSW023.exe (December 2022): both MCU paths reach the PC addition
  // at 0x48F303. This doesn't extend the transfer or readback range.
  report.expectedSum = (report.rawSum + 0x01fe0000) >>> 0;
  report.sumRule = 'YFSW023 MCU';
}

async function programMcu(t, target, firmware, ui, report, panelIntent) {
  report.phase = 'selection';
  await sendPacketAck(t, PKT_ECHO_MODEL, 'Step 3: echo model', ui);
  await sendPacketAck(t, PKT_SEGMENT_SEL, 'Step 4: segment select', ui);
  await sendPacketAck(t, PKT_CONFIG[target], 'Step 5: config', ui);
  report.phase = 'baud-switch';
  await step6BaudSwitch(t, target, ui, report.strictMap);
  report.baud = PROGRAM_BAUD[target];
  report.phase = 'erase';
  const eraseStart = performance.now();
  try { await step7Erase(t, ui, report); }
  finally { report.eraseWaitMs = Math.round(performance.now() - eraseStart); }
  report.phase = 'status';
  await pollStatus(t, '#1', ui, report);
  await pollStatus(t, '#2', ui, report);
  report.phase = 'prepare-transfer';
  await redirectable(t, 0x4c, 0xcc, 'Step 9: sector write', ui);
  await redirectable(t, 0x4d, 0xcd, 'Step 10: page finalise', ui);
  report.phase = 'status';
  await pollStatus(t, '#3', ui, report);
  report.phase = 'prepare-transfer';
  await sendPacketAck(t, [0x43], 'Step 11: write confirm', ui);
  report.phase = 'transfer';
  const transferStart = performance.now();
  try { await transfer(t, firmware, ui, report); }
  finally { report.transferMs = Math.round(performance.now() - transferStart); }
  if (panelIntent) ui.progress(1, 'Checking PANEL checksum…');
  await verifyProgrammed(t, firmware, ui, report);

  ui.log('Firmware written successfully.', 'ok');
  ui.log('Power OFF and remove DC' + (target === 'main' ? ', slide the rear PGM switch back RIGHT,' : ',') +
    ' disconnect USB, then power-cycle normally.', 'dim');
}

// Open a bounded, one-shot MAIN boot session in Renesas State 2 (Inquiry/Selection).
// Never selects, erases or writes during open. Callers may recheck inquiries or
// explicitly continueWrite once on the same open transport without a second Step 0.
async function openMainSession(t, opts = {}) {
  const { target = 'main', dryRun = true, readback = false, firmware, expected = '', ui: rawUi, wrapTransport } = opts;
  if (target !== 'main') throw new Error('Held boot sessions are supported for MAIN only');
  if (dryRun !== true || readback !== false)
    throw new Error('Opening a MAIN session is read-only; pass dryRun: true without readback');
  const ui = makeUI(rawUi);
  const report = { schema: 1, target: 'main', dryRun: true, readback: false, phase: 'preflight',
    outcome: 'stopped', eraseMapRequested: true, verification: 'inquiries-only',
    eraseAttempted: false, eraseAck: false, status: [], blockAcks: 0, endAck: false,
    matchedBytes: 0, resumedSession: false, sessionHeld: false };
  const started = performance.now();
  let opened = false;
  try {
    const image = await prepareImage('main', { firmware, expected, dryRun: true, readback: false, ui }, report);
    applyImageMetadata(image, report);
    const conn = wrapTransport ? wrapTransport(t) : t;
    ui.log('FT-891 MAIN firmware writer  (DRY RUN: read-only handshake)');
    report.phase = 'sync';
    await conn.open(19200);
    opened = true;
    await inquire(conn, 'main', ui, report);
    if ((await conn.drainTail(1, 20)).length) throw new Error('Unexpected trailing data after MAIN inquiries');
    conn.assertNoInput();
    report.outcome = 'inquiries-complete';
    report.sessionHeld = true;
    ui.log('DRY RUN OK — handshake complete. Connection held open for MAIN; no erase, write or readback sent.', 'ok');
  } catch (err) {
    if (opened) { try { await t.close?.(); } catch (_) {} }
    throw err;
  } finally {
    report.elapsedMs = Math.round(performance.now() - started);
    try { rawUi?.diagnostics?.(report); } catch { /* never affect verification */ }
  }

  let active = true;
  let busy = false;
  let closed = false;
  let invalidReason = '';
  const listeners = new Set();

  function retire(reason) {
    if (!active && invalidReason) return;
    active = false;
    if (!invalidReason) invalidReason = reason || 'closed';
    t.watchIdle?.(null);
    const pending = [...listeners];
    listeners.clear();
    for (const fn of pending) {
      try { fn(invalidReason); } catch (_) {}
    }
  }

  async function close(reason = 'closed') {
    retire(reason);
    if (!closed) {
      closed = true;
      try { await t.close?.(); } catch (_) {}
    }
  }

  function isHealthy() {
    if (!active || closed) return false;
    if (t.isOpen && !t.isOpen()) return false;
    if (t.buf && t.buf.length > 0) return false;
    return true;
  }

  function armIdle() {
    t.watchIdle?.((reason) => {
      void close(reason || 'transport-invalidated');
    });
  }
  armIdle();

  function onInvalidate(fn) {
    if (typeof fn !== 'function') return () => {};
    if (!isHealthy()) {
      const reason = invalidReason || 'transport-invalidated';
      void close(reason);
      try { fn(reason); } catch (_) {}
      return () => {};
    }
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  async function recheck(recheckOpts = {}) {
    if (busy || !isHealthy()) {
      const reason = invalidReason || (busy ? 'busy' : 'transport-invalidated');
      await close(reason);
      throw new Error(`MAIN boot session is no longer active (${reason}); start from a fresh MAIN entry.`);
    }
    const { target: rTarget = 'main', dryRun: rDry = true, readback: rReadback = false,
      firmware: rFw, expected: rExp = '', ui: rRawUi, wrapTransport } = recheckOpts;
    if (rTarget !== 'main') throw new Error('Held boot sessions are supported for MAIN only');
    if (rDry !== true || rReadback !== false)
      throw new Error('Rechecking a MAIN session is read-only; pass dryRun: true without readback');

    busy = true;
    t.watchIdle?.(null);
    const rUi = makeUI(rRawUi);
    const rReport = { schema: 1, target: 'main', dryRun: true, readback: false, phase: 'preflight',
      outcome: 'stopped', eraseMapRequested: true, verification: 'inquiries-only',
      eraseAttempted: false, eraseAck: false, status: [], blockAcks: 0, endAck: false,
      matchedBytes: 0, resumedSession: true, sessionHeld: false };
    const rStarted = performance.now();
    try {
      const image = await prepareImage('main', { firmware: rFw, expected: rExp, dryRun: true, readback: false, ui: rUi }, rReport);
      applyImageMetadata(image, rReport);
      if (t.isOpen && !t.isOpen()) throw new Error('MAIN boot session closed before recheck');
      t.assertNoInput();
      const conn = wrapTransport ? wrapTransport(t) : t;
      rUi.log('FT-891 MAIN firmware writer  (DRY RUN: rechecking open session)');
      await inquireState2(conn, rUi, rReport);
      if ((await conn.drainTail(1, 20)).length) throw new Error('Unexpected trailing data after MAIN recheck');
      conn.assertNoInput();
      rReport.outcome = 'inquiries-complete';
      rReport.sessionHeld = true;
      rUi.log('DRY RUN OK — open session rechecked without Step 0. No erase, write or readback sent.', 'ok');
      busy = false;
      armIdle();
      return Object.freeze({ ...rReport });
    } catch (err) {
      busy = false;
      await close('recheck-failed');
      throw err;
    } finally {
      rReport.elapsedMs = Math.round(performance.now() - rStarted);
      try { rRawUi?.diagnostics?.(rReport); } catch { /* never affect verification */ }
    }
  }

  async function continueWrite(writeOpts = {}) {
    if (busy || !isHealthy()) {
      const reason = invalidReason || (busy ? 'busy' : 'transport-invalidated');
      await close(reason);
      throw new Error(`MAIN boot session is no longer active (${reason}); start from a fresh MAIN entry.`);
    }
    // Consume immediately before any await so a session can never be reused.
    active = false;
    busy = true;
    invalidReason = 'consumed';
    t.watchIdle?.(null);
    listeners.clear();

    const { target: wTarget = 'main', dryRun: wDry = false, readback: wReadback = false,
      firmware: wFw, expected: wExp = '', ui: wRawUi, wrapTransport } = writeOpts;
    const wUi = makeUI(wRawUi);
    const wReport = { schema: 1, target: 'main', dryRun: false, readback: wReadback === true,
      phase: 'preflight', outcome: 'stopped', eraseMapRequested: true,
      verification: 'checksum+readback', eraseAttempted: false, eraseAck: false,
      status: [], blockAcks: 0, endAck: false, matchedBytes: 0, resumedSession: true };
    const wStarted = performance.now();
    try {
      if (wTarget !== 'main') throw new Error('Held boot sessions are supported for MAIN only');
      if (wDry !== false) throw new Error('continueWrite cannot run as a dry run');
      if (wReadback !== true) throw new Error('MAIN requires same-session readback; stopped before continuing');
      const image = await prepareImage('main', { firmware: wFw, expected: wExp, dryRun: false, readback: true, ui: wUi }, wReport);
      applyImageMetadata(image, wReport);
      if (t.isOpen && !t.isOpen()) throw new Error('MAIN boot session closed before continuing');
      t.assertNoInput();
      const conn = wrapTransport ? wrapTransport(t) : t;
      wUi.log('FT-891 MAIN firmware writer  (continuing open session; skipping Step 0 sync)');
      await inquireState2(conn, wUi, wReport);
      if ((await conn.drainTail(1, 20)).length) throw new Error('Unexpected trailing data after MAIN re-inquiry');
      conn.assertNoInput();
      await programMcu(conn, 'main', image, wUi, wReport, undefined);
      wReport.outcome = 'complete';
    } finally {
      busy = false;
      await close('completed');
      wReport.elapsedMs = Math.round(performance.now() - wStarted);
      try { wRawUi?.diagnostics?.(wReport); } catch { /* never affect verification */ }
    }
  }

  return Object.freeze({
    target: 'main',
    get active() { return !busy && isHealthy(); },
    get invalidReason() { return invalidReason; },
    onInvalidate,
    recheck,
    continueWrite,
    close,
  });
}

// Separate hosted-browser contract, never inferred from readback:false. The
// ordinary PANEL entry point remains a map diagnostic with writes blocked.
async function flashPanelChecksum(t, opts) {
  const { target, dryRun, readback, expected = '', firmware, ui } = opts;
  if (target !== 'panel' || typeof dryRun !== 'boolean' || readback !== false || 'verification' in opts)
    throw new Error('Expected explicit PANEL checksum options without readback');
  if ((!dryRun || firmware) && (typeof expected !== 'string' || !/^panel:[0-9a-f]{64}$/i.test(expected)))
    throw new Error('PANEL requires a pinned target and SHA-256');
  return flashMcu(panelReplies(t), { target, dryRun, readback, expected, firmware, ui }, 'checksum');
}

// Only a reviewed engine change can add recognition and physical qualification.
// Neither stock nor panel-relay 0.1 emits an identity. No speculative probe.
const qualifiedPanelProfiles = Object.freeze([]);
function identifyPanelSession(session) {
  return { kind: 'absent', session };
}

async function choosePanelProfile(t, intent) {
  // A new object for this exclusive open, never an earlier boot or tab.
  const session = Object.freeze({ connection: t });
  const evidence = await identifyPanelSession(session);
  if (evidence?.session !== session) throw new Error('Missing or stale PANEL session evidence');
  if (evidence.kind === 'absent' && intent !== 'require-full' && Object.keys(evidence).length === 2) return null;
  if (evidence.kind !== 'positive' || intent === 'checksum')
    throw new Error('PANEL verification requires a qualified running relay; stopped before selection');
  const matches = qualifiedPanelProfiles.filter(profile =>
    profile.scheme === evidence.scheme && profile.implementation === evidence.implementation &&
    profile.mainSha256 === evidence.mainSha256 && profile.loader === evidence.loader &&
    profile.readBytes === evidence.readBytes);
  if (matches.length !== 1 || ![16, 128, 1024].includes(matches[0].readBytes))
    throw new Error('Unqualified or ambiguous PANEL relay and loader profile');
  return matches[0];
}

// Live hosted entry only. Callers may *require* full but cannot grant it,
// supply a witness, select a chunk size or opt out on a qualified connection.
async function flashPanelVerified(t, opts) {
  const { target, dryRun, expected, firmware, ui, verification } = opts;
  if (target !== 'panel' || dryRun !== false || 'readback' in opts ||
      !['compatibility-or-full', 'require-full'].includes(verification) ||
      typeof expected !== 'string' || !/^panel:[0-9a-f]{64}$/i.test(expected))
    throw new Error('Expected explicit PANEL verification intent and pinned SHA-256');
  return flashMcu(panelReplies(t), { target, dryRun, expected, firmware, ui }, verification);
}

// Don't consume a surplus ACK as the answer to a later command. Map and
// memory replies are multipart: check at the frame boundary, not mid-body.
function panelReplies(t) {
  let multipart = false;
  return {
    open: baud => t.open(baud),
    clearInput() { t.assertNoInput(); },
    reopen(baud) { t.assertNoInput(); return t.reopen(baud); },
    assertNoInput: () => t.assertNoInput(),
    send(bytes) {
      t.assertNoInput();
      multipart = bytes[0] === 0x26 || bytes[0] === 0x52;
      return t.send(bytes);
    },
    drainTail: (...args) => t.drainTail(...args),
    async readExactly(n, timeout) {
      const r = await t.readExactly(n, timeout);
      if (r && r.length !== n) throw new Error('Unexpected reply length');
      if (!multipart) t.assertNoInput();
      return r;
    },
  };
}

async function flashMcu(t, opts, panelIntent) {
  const { target, dryRun = false, readback = false } = opts;
  if (target !== 'main' && target !== 'panel') throw new Error('Expected MAIN or PANEL');
  // No raw replies, exception text, firmware or port identity in diagnostics.
  if (typeof dryRun !== 'boolean' || typeof readback !== 'boolean') throw new Error('Invalid verification options');
  const report = { schema: 1, target, dryRun, readback, phase: 'preflight', outcome: 'stopped',
    eraseMapRequested: !panelIntent,
    verification: dryRun ? 'inquiries-only' : panelIntent ? 'pending' : 'checksum+readback',
    eraseAttempted: false, eraseAck: false, status: [], blockAcks: 0, endAck: false, matchedBytes: 0 };
  const started = performance.now();
  try {
    await runFirmware(t, opts, report, panelIntent);
    report.outcome = dryRun ? 'inquiries-complete' : 'complete';
    if (panelIntent && !dryRun) return Object.freeze({ ...report });
  } finally {
    report.elapsedMs = Math.round(performance.now() - started);
    try { opts.ui?.diagnostics?.(report); } catch { /* never affect verification */ }
  }
}

async function runFirmware(t, opts, report, panelIntent) {
  const { target, dryRun, readback } = report;
  const ui = makeUI(opts.ui);
  const firmware = await prepareImage(target, opts, report);
  if (!dryRun && !panelIntent && !readback)
    throw new Error(target.toUpperCase() + ' requires same-session readback; stopped before connecting');
  if (!dryRun && target === 'panel' && !panelIntent)
    throw new Error('PANEL writes blocked before connecting: long replies through MAIN are unverified. Use offline preflight or a fresh dry run only.');
  applyImageMetadata(firmware, report);
  ui.log(`FT-891 ${target.toUpperCase()} firmware writer${dryRun ? '  (DRY RUN: read-only handshake)' : ''}`);

  report.phase = 'sync';
  await t.open(19200);
  if (panelIntent && !dryRun) {
    report.phase = 'relay-policy';
    report.intent = panelIntent;
    const profile = await choosePanelProfile(t, panelIntent);
    report.verification = profile ? 'checksum+readback' : 'checksum';
    if (profile) {
      report.readback = report.strictMap = report.eraseMapRequested = true;
      report.readBytes = profile.readBytes;
      ui.log('PANEL full verification: erase map, checksum and all 393,216 bytes.', 'dim');
    }
  }
  if (panelIntent && !report.readback)
    ui.log('PANEL short inquiries: no erase map or byte readback.', 'dim');
  report.phase = 'sync';
  await inquire(t, target, ui, report);
  if (panelIntent) {
    if ((await t.drainTail(1, 20)).length) throw new Error('Unexpected data after PANEL inquiries');
    t.assertNoInput();
  }

  if (dryRun) {
    ui.log('DRY RUN OK — handshake complete. No erase, write or readback sent.', 'ok');
    return;
  }

  await programMcu(t, target, firmware, ui, report, panelIntent);
}

// ---- DSP path --------------------------------------------------------------

async function dspSync(t, ui) {
  ui.log(`Step 0: DSP sync at ${DSP_BAUD} baud`, 'dim');
  await t.open(DSP_BAUD);
  t.clearInput();
  let got = 'timeout';
  for (let attempt = 0; attempt < 3; attempt++) {
    await t.send([DSP_SYNC]);
    const r = await t.readExactly(1, 3000);
    if (r && r[0] === DSP_ACK) { ui.log('  DSP sync OK (0x06)', 'ok'); return; }
    got = r ? `0x${hex(r[0])}` : 'timeout';
    if (attempt < 2) { ui.log(`  retry (${got}) ...`, 'dim'); t.clearInput(); }
  }
  throw new Error(`DSP sync failed: sent 0x07, expected 0x06, got ${got}. Enter DSP WRITE MODE and retry`);
}

async function dspTransfer(t, data, ui) {
  let padded = data;
  const pad = ((-data.length) % DSP_BLOCK + DSP_BLOCK) % DSP_BLOCK;
  if (pad) { padded = new Uint8Array(data.length + pad); padded.set(data); }
  const total = padded.length / DSP_BLOCK;
  ui.log(`Step 1: DSP data transfer — ${total} × ${DSP_BLOCK} B blocks`, 'dim');
  for (let i = 0; i < total; i++) {
    await t.send(padded.subarray(i * DSP_BLOCK, (i + 1) * DSP_BLOCK));
    const r = await t.readExactly(1, 3000);
    if (!r || r[0] !== DSP_ACK) {
      const got = r ? `0x${hex(r[0])}` : 'timeout';
      const tail = await t.drainTail(16, 200);
      const hint = tail.length ? `; late bytes: ${hexSpace(tail)}` : '; nothing further';
      throw new Error(`block ${i + 1}/${total}: no ACK (${got})${hint}`);
    }
    if ((i + 1) % 8 === 0 || i === total - 1) ui.progress((i + 1) / total, `block ${i + 1}/${total}`);
  }
}

/**
 * Flash DSP firmware (raw .dat).
 * @param {import('./transport.js').WebSerialTransport} t
 * @param {{firmware?:Uint8Array, dryRun?:boolean, expected?:string, ui?:object}} opts
 */
async function flashDsp(t, opts) {
  const { dryRun = false } = opts;
  const ui = makeUI(opts.ui);
  const firmware = await prepareImage('dsp', opts);
  ui.log(`FT-891 DSP firmware writer${dryRun ? '  (DRY RUN: sync only)' : ''}`);

  await dspSync(t, ui);
  if (dryRun) {
    ui.log('DRY RUN OK — radio answered the DSP sync (0x07 → 0x06). No data written.', 'ok');
    return;
  }
  await dspTransfer(t, firmware, ui);
  ui.log('DSP firmware written successfully.', 'ok');
  ui.log('Power OFF, disconnect USB, power-cycle, confirm via Menu 18-02 [DSP VERSION].', 'dim');
}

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
async function extractZipEntries(zipBytes) {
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

function crc32Bytes(bytes) {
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
function createZipArchive(entries, { date = new Date() } = {}) {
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
