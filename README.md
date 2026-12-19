<img align="right" src="Radio-Firmware-Lab-Logo.png" alt="Radio Firmware Lab" width="144" />

# Radio Firmware Lab — FT-891 Open Firmware Mods

## Download the new FT-891 installer — v0.2.0 Experimental

**[Download the installer ZIP](https://github.com/RadioFirmwareLab/FT-891-Open-Firmware-Mods/releases/download/v0.2.0/RFL-FT891-Experimental-Installer-RC2.zip)** · [Release details](https://github.com/RadioFirmwareLab/FT-891-Open-Firmware-Mods/releases/tag/v0.2.0)

Choose install modified firmware or restore original Yaesu firmware. Requires the exact official December 2022 Yaesu firmware ZIP for a new installation. Extract the download and read START-HERE.md before opening the HTML in desktop Edge or Chrome. One physical FT-891 has passed install and restore; first-time backup and recovery workflow passed offline tests. This is an experimental pre-release, not a full RF qualification. No TX-inhibit change.

**[Operating guide — all modified radio features](OPERATING-GUIDE.md)** · exact button sequences, profiles, shortcuts and LCD illustrations.

The earlier v0.1.0 package below is retained for the original N1RWJ build only; it is not the stock-direct installer.


Independent experimental improvements to N1RWJ's Yaesu FT-891 Open Firmware. Not affiliated with Yaesu or N1RWJ.

## F-button latch — v0.1.0 (experimental)

This modification allows the additional F-button shortcuts to remain visible after releasing F, so the operator can select them with one hand. It retains the original short-press function list and long-press numbered menu.

| Operation | Original N1RWJ build | RFL F-button latch |
| --- | --- | --- |
| Brief tap F | Function list | Unchanged |
| Hold F until shortcut preview appears, then release (250 ms to under 2 s) | Preview cancels | Preview remains visible |
| Press A/B/C or CLAR | Normally requires the F chord for the shifted shortcut | Invokes the original shifted shortcut once |
| Tap F while latched | Not applicable | Cancels latch |
| Hold F for about 2 s | Numbered menu | Unchanged |
| Ordinary MULTI operation | Original behavior | Unchanged |

### Inspect the modifications online — no installer required

- [Actual source diff](source/latch-only.diff) — changes to the MAIN key-dispatch H8SX assembly, matching host C logic, patch metadata, and tests.
- [Replacement patch JSON](source/key-bus-latched.patch.json) — replacement byte regions and exact base hash.
- [Source and build notes](source/README.md) — pinned upstream revisions and reproducibility.
- [Installer source](installer/) — offline archive verification, patch preparation, ZIP support and programming UI/engine.
- [Compatibility and recovery instructions](START-HERE.md) — read before attempting a hardware update.
- [Verification records](verification/) — simulation and mocked programming tests.

The original 250 ms preview and 2 s menu timing are retained. Releasing F after the preview sets the existing one-byte hold state to 0x80 instead of clearing it. The display formatter checks this latched state and draws the original shifted labels on eligible screens. The dispatcher consumes the shifted shortcut once, clears the latch, and preserves normal handling of other keys. The RX/screen guards are retained and extended. No added FRAM storage, no PANEL or DSP modifications, and no change to ordinary MULTI logic.

### Download only if you intend to test the firmware

[Experimental v0.1.0 release](https://github.com/RadioFirmwareLab/FT-891-Open-Firmware-Mods/releases/tag/v0.1.0)

The actual installer, source, documentation and checksums are in the explicitly named **RFL-FT891-F-Button-Latch-v0.1.0-Experimental.zip** release asset. Do not use the GitHub-generated Source code zip as an installer; the v0.1.0 tag predates the addition of the browseable source to the main branch.

Only N1RWJ distribution 8, original MAIN build `03JGG0000P`, is supported. Resulting MAIN build: `03TGG00007`. The installer requires matching original image/manifest and two verified FRAM backup passes. The download contains no proprietary Yaesu firmware image or radio-specific backup.

Release asset SHA-256: `06e1641c71cea68dfb836c12048407dc18f2f5d21ff728239272004df81f3b65`

### Verification and limitations

The original installer was used on one physical FT-891, with operator-reported full 384 KiB MAIN readback, normal boot and successful F-button shortcut tests. The rebranded release installer was tested against the same offline fixture and mocked bootloader, and generates the byte-identical MAIN image. Full hardware qualification and RF testing have not been performed. The operator traced the earlier transmit event to double-pressing soft key B while it was assigned to the tuner on the earlier non-latching firmware; this is an operator report, not an independent RF diagnosis. No TX-inhibit patch was introduced. Physical lock-button interaction has not been systematically verified.

This is a MAIN-only experimental patch, not a replacement for the complete upstream firmware. Retain your original installer archive and verified radio-specific backup. Do not share those private files.

### Attribution

Original firmware research and patches: N1RWJ / Robert Jackson.
Flashing engine: Franco Venturi and 891flash contributors.
Upstream project: https://ft891.n1rwj.com/

Pinned upstream versions:
- [ft-891-patches](https://github.com/rwjblue/ft-891-patches/tree/000d069a22d8c38289a244d9cbc53d4264446051)
- [ft-891-firmware-study](https://github.com/rwjblue/ft-891-firmware-study/tree/78a1d35c559450dc087cc6b90f501c065210ea41)
- [891flash](https://github.com/rwjblue/891flash/tree/e0cc5c8e1636eb0aa4453fdbc99e3900e5b0dc6e)

The original upstream MIT notices are included in the source and installer directories.

[Radio Firmware Lab on YouTube](https://www.youtube.com/@RadioFirmwareLab) · [F-button demonstration](https://www.youtube.com/shorts/2xPtFxLF8XM)
