# Radio Firmware Lab — FT-891 F-button latch
**Experimental preview 0.1.0 — 19 December 2026**

A small modification to N1RWJ's FT-891 Open Firmware, not an official Yaesu or N1RWJ release.

## What changes
- Brief tap F: original function list.
- Hold F until the extra shortcut labels appear, then release: shortcuts remain visible without holding F.
- Press A/B/C or CLAR to invoke the corresponding original shifted shortcut. Select the shortcut before adjusting MULTI; ordinary MULTI behavior is unchanged.
- Tap F to cancel the latched shortcut page. Long hold F (about two seconds): original numbered menu.
- MAIN only. PANEL and DSP are not modified. Existing soft-key pages and other settings are not intentionally changed.

## Compatibility — read this first
This package accepts only N1RWJ distribution 8, original MAIN build **03JGG0000P**. The modified build is **03TGG00007**. All characters resembling O are numerical zeroes. Check Menu 18-01 before doing anything. If the original code is different, stop; do not force it. This is not a stock-to-custom installer. You need the matching complete N1RWJ installer archive and a verified two-pass backup from your own radio. If the matching build is unavailable from the upstream project, do not substitute another build.

A single physical FT-891 was updated using the original installer on 19 December: the operator reported a full 384 KiB byte-for-byte MAIN readback, successful normal boot and working F-latch, HSP/MULTI and BFO operation. The renamed public installer has been retested against the same offline fixture and mock bootloader; it has not itself been run on a second physical radio. The firmware output is identical to the tested candidate. This is not general release qualification, RF qualification or a guarantee against failure. An unexpected transmit event occurred before the latch update; its cause has not been established. This patch is not a claimed fix for unintended TX.

**For experienced early testers only.** Do not proceed if you cannot recover your radio or accept the risk of a failed update. Keep the radio on a suitable hard ventilated surface; do not key the transmitter during this process.

## 1 — Prepare and back up (radio in normal operation)
1. Keep your original N1RWJ complete archive and private two-pass FRAM backup. If you do not have both, use N1RWJ's backup facility in normal mode first: https://ft891.n1rwj.com/flash.html . Keep the radio idle while it reads. Confirm both 32 KiB passes match.
2. Disconnect the radio from USB for offline preparation. Extract this whole ZIP. On a desktop Windows PC open **RFL-FT891-MAIN-Installer.html** in Edge or Chrome. No installation or internet connection is needed by this local installer.
3. Select your complete N1RWJ installer archive (not the Yaesu stock ZIP and not this ZIP). If the backup is not included in that archive, select your separate backup ZIP as well. Click **Verify and prepare offline**.
4. Confirm original MAIN **03JGG0000P**, new MAIN **03TGG00007**, matching backup passes, and PANEL/DSP unchanged. Save the private recovery ZIP, keep the original archive separately and confirm the checkbox. Do not share either archive; these may contain your settings/calibration data.
5. A failed compatibility or backup check is a stop condition, not a prompt to try another random file.

## 2 — MAIN dry run (no writes)
1. Close QtFT891 and other CAT applications. Disconnect microphone and any accessory capable of keying PTT; reconnect USB. Switch off the external DC supply and remove DC power from the radio.
2. With DC absent, move rear PGM switch **LEFT**. Reconnect DC and switch on the external supply. Do not press the radio's front power button. The display should remain blank in MAIN programming mode.
3. Choose **RFL F-key latch** in the installer. Confirm the programming-mode checkbox and click **Select Enhanced port and dry run**. Select the FT-891 **Enhanced** USB serial port.
4. The required result is **Dry run passed. Connection held open. No erase or write sent.** Stop on any error. The dry run verifies programming transport, not the installed image or backup ownership.

## 3 — Write MAIN once
1. Only if you accept the experimental risk and the dry run passed: leave the successful connection open. Do not click Close dry run unless you intend to cancel the operation.
2. Type **03TGG00007** into the confirmation box and click **Erase, write MAIN and verify all 384 KiB**.
3. Do not interrupt DC or USB, move PGM, close the browser or allow the PC to sleep during erase, write or readback.
4. Wait for **MAIN fully verified**. The installer requires all 393,216 bytes to match. If this message does not appear, stop. Save diagnostics; keep DC and USB connected if writing may still be active and seek recovery guidance. Do not blindly retry.
5. Only after a successful full readback: remove DC power, return PGM **RIGHT**, reconnect the normal cables/antenna or suitable load while power is off, reconnect DC and boot normally with the front power button. Open Menu 18-01: it should report **03TGG00007**. PANEL and DSP versions should be unchanged. No additional PANEL flash is required.

## 4 — Check receive-only behavior
With external CAT and PTT control disconnected, check the F tap, brief hold/release, cancel, long hold, and the intended shifted shortcut. Verify memories and settings. If unintended transmit occurs or the radio fails to return to receive, switch off if no programming operation is active and stop using the candidate. Do not treat this as proof of RF or TX safety.

## Recovery
Retain your original complete installer archive and the separately saved private recovery ZIP. Only when safe to enter programming mode again, reopen this installer and prepare the original archives as in step 1. Select **Original MAIN rollback** *before* the dry run, repeat the MAIN programming sequence using the original typed code **03JGG0000P**, and require full byte readback before normal boot. A rollback restores MAIN only, not PANEL, DSP or FRAM. The installer does not restore FRAM; use appropriate upstream recovery guidance for settings/calibration problems. If the MAIN bootloader cannot be reached, do not try a different target or random firmware.

## Credits and source
Original firmware modifications and research: N1RWJ / Robert Jackson.
Programming engine: 891flash / Franco Venturi and contributors.
- https://ft891.n1rwj.com/
- https://github.com/rwjblue/ft-891-patches
- https://github.com/rwjblue/ft-891-firmware-study
- https://github.com/rwjblue/891flash

The included source diff targets the pinned upstream commit in installer/plan.json; the JSON is the replacement patch, not a complete firmware image. Do not add it as a custom mod alongside the hosted Recommended set: it replaces a shared pinned provider. Original licences are included. The distribution contains no Yaesu firmware images, no radio backups, and no individual operator data. Prepared images and backups stay local and private.

Candidate MAIN SHA-256:
`a7f834c4c4d05824ff3e218e6d74a6dffc02e1ac1f9ee44c90ed7655d0e4c9cc`

For feedback, report the original and resulting build codes and whether the F controls work. Never post private archive contents, FRAM or serial/calibration information.

Radio Firmware Lab — https://www.youtube.com/@RadioFirmwareLab
