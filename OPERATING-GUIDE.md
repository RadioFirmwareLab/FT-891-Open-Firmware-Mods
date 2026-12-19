# FT-891 modified firmware — operating guide

**Radio Firmware Lab · MAIN 03TGG00007 · Experimental v0.2.0**

This is the everyday operating guide, not the installation procedure. See the [release and installation instructions](https://github.com/RadioFirmwareLab/FT-891-Open-Firmware-Mods/releases/tag/v0.2.0) for backup, programming and stock restoration. Based on N1RWJ distribution 8 with the RFL F-key latch. Installation and stock restoration were checked on one radio; the source-defined features below are not all independently hardware/RF qualified.

**Receive-only familiarisation:** avoid pressing any control labelled QTUNE, TNR, MOX or a transmit voice-memory shortcut. The firmware does not disable transmission. Check TX frequency, power, mode, SPLIT, clarifier and audio/PTT routing before any authorised transmission. Do not enter Service Alignment with this firmware installed.

## Front-panel controls and display

![FT-891 functional map showing the top keys, MULTI knob, F, A/B/C, CLAR, LCD and main dial](RFL-FT891-control-map.svg)

*Original RFL position map, based on the physical control descriptions in Yaesu's FT-891 Operating Manual, printed pp. 17–21, and Quick Manual. Not to scale. The LCD rectangle identifies the physical display, not a fabricated screenshot.*

- **MULTI** is the small lower-left rotary/push control. Turn to highlight or adjust; push to choose. The large MAIN DIAL on the right is primarily for tuning.
- **F**, **A**, **B**, **C**, **CLAR** are in that order beneath the LCD. Read the current soft-key labels on the display before using A/B/C.
- **BAND** and **FAST** are on the top edge. A/B selects the active VFO; the PWR/LOCK key is distinct from the software PWR function.
- In normal receive, the LCD shows the active frequency, mode, meter, sub-VFO/clarifier information and soft-key labels. The separate TX/BUSY lamp is green for open squelch and red in TX. On the modified build the voltage is shown at the top right. See the genuine MODS LCD photograph in section 2.
- Brief F presses cycle the function pages, including MODS on this firmware. Hold F approximately two seconds from normal RX for numbered menus; the stock manual describes a shorter hold. In a numbered menu, turn MULTI to select, push to edit, turn to change, push to save, then tap F to exit.

![Numbered menu and standard function navigation sequences](RFL-FT891-menu-navigation.svg)

*RFL sequence diagram based on the stock navigation described in the Yaesu Operating Manual, printed pp. 44–45 and 51, with modified F timing. Not a simulated LCD.*

## 1. F button — one-handed shortcuts

On the normal receive screen, close any open popup first.

![Three F-key gestures and their results](RFL-FT891-F-gestures.svg)

| Gesture | Action |
|---|---|
| Briefly tap F | Normal function list; further taps cycle enabled pages. |
| Hold F until inverted shortcut labels appear (about ¼ second), then release before 2 seconds | RFL keeps the shifted labels visible. |
| Tap A, B or C while latched | Runs that displayed shifted favourite once; normal labels return. |
| Tap CLAR while latched | Switches the plain soft-key page (PG1/PG2). |
| Tap F while latched | Cancels the shift without running anything. |
| Hold F for about 2 seconds on RX | Opens the numbered settings menu. |
| Hold F and turn MULTI | Original Shift MULTI adjustment; keep F physically held while turning. Release to return to the normal control. |

A/B/C can be assigned to transmitting functions, so read the labels before touching them. RFL changes the key-bus latch only, not routine MULTI pushes or tuning. Original simultaneous F+letter chords still work. On the normal list, tap F to move through pages; hold F to leave it. Inside the numbered menu, tap F to leave.

## 2. MODS — QTUNE, PROFL and PWR

Tap F repeatedly until MODS appears. Turn the small lower-left **MULTI** knob to highlight a cell, then press MULTI to open it. Do not confuse the large main tuning dial with MULTI.

| QTUNE | PROFL | PWR |
| :---: | :---: | :---: |
| Tuning carrier — can transmit immediately | Save/recall operating profiles | Adjust selected TX power setting in RX |

![Actual FT-891 MODS screen on the RFL build](FT891-MODS-screen.webp)

*Photograph of the actual radio; QTUNE is highlighted, not selected.*

**CLAR:BIND** at the top is a shortcut assignment hint, not a fourth tool. To bind the entire MODS page to a normal A/B/C key, tap CLAR on the MODS grid, check for `BIND MODS: A B C`, then hold your desired letter for about a second. A saved confirmation identifies the bank/key. Hold F to leave. The letter now opens MODS without running a tool. Tap CLAR or F to cancel the bind prompt; turning/pushing MULTI or a short letter tap also cancels.

To bind an individual eligible tool, highlight PWR (or QTUNE, which can transmit) without pushing MULTI, then hold A/B/C until saved. PROFL is grid-only. PWR can also be assigned as a shifted favourite with F+letter or to Shift MULTI with F+push MULTI while highlighted.

## 3. PROFL — four operating profiles

The labels are P1:SSB, P2:CW, P3:FT8 and P4:USR. They are names only: any slot can store any supported mode.

![Profile save and recall button sequence](RFL-FT891-profile-steps.svg)

**Save your current setup**

1. Set the radio as desired in receive mode.
2. Tap F until MODS; highlight PROFL; press MULTI and release.
3. Turn MULTI to choose the slot. EMPTY means no saved setup.
4. **Hold MULTI for about one second** (a new press). A beep and SAVED confirm the snapshot; it returns to the operating screen. Saving replaces that slot. This gesture was physically confirmed on P1:SSB.
   
**Recall:** open PROFL again, select the desired slot, then briefly press MULTI. A valid record loads and returns to RX; EMPTY changes nothing. Tap F to return to MODS, hold F to exit. The picker closes after roughly six seconds without activity.

### What is kept in a profile?

| Saved and recalled | Details |
|---|---|
| Operating mode | USB/LSB, CW, DATA etc.; fixed memory channels follow stock rules. |
| Power and audio | 16-01–06 HF/50 MHz power, 16-07–14 mic/data gain, 16-15 tuner, 16-16–22 VOX, 15-01–18 TX EQ/P-EQ. |
| Keying and mode menus | Keyer type/weight, CW break-in/delay/QSK/PC keying, DATA mode/shift/input/PTT/BFO, SSB mic/BFO/PTT/TX filter, RX contour/notch/APF widths. |
| Live operating controls | PROC/MEQ/MONI, VOX/KEYER, monitor levels, CW pitch/speed, processor level, primary TX meter. Tuning-step menu settings are included. |

Profiles store the menu block with protected global fields excluded from recall. **Not a memory/VFO/frequency backup:** active A/B selection, SPLIT, station calibration (including REF FREQ ADJ), memory group counts, protected display settings, beep, RF/SQL control, CAT speed/TOT/RTS, APO/fan, emergency setting and contest serial are not overwritten. RX filter states remain in band/VFO records rather than profile snapshots. Recall changes normal saved settings; reverting firmware does not undo them. Check mode and TX settings after recalling any profile. Older or corrupt records show EMPTY.

## 4. PWR — the correct power setting automatically

F → MODS → highlight PWR → push MULTI. The box names the **active transmit VFO's** power register, including in SPLIT. Turn MULTI to edit; each step saves immediately. Tap MULTI or F, or wait about three seconds, to dismiss. This changes a setting, not a measured output, and does not itself transmit.

| TX mode | HF | 50 MHz |
|---|---|---|
| SSB | 16-01 | 16-04 |
| AM | 16-02 | 16-05 |
| CW/FM/RTTY/DATA | 16-03 | 16-06 |

Shift MULTI defaults to this dynamic setting unless previously customised. Hold F, check the MLT: preview, turn MULTI, release F. A favourite labelled HSP, HFP, AMP, 6SP, 6AP or 6PW edits a fixed register instead.

## 5. QTUNE — quick tuning (TX feature, not an RX demonstration)

**Selecting QTUNE with MULTI, or tapping a plain key assigned to QTUNE, requests a carrier immediately, without confirmation.** Highlighting it is passive. It is not an ATAS motor drive or an automatic SWR sweep. Source specifies a timed CW carrier at the lower of 5 W and the active power setting, about ten seconds maximum, with a countdown and SWR/PO display. Low SWR does not end it early. Tap CLAR or MULTI to cancel the request; main-dial movement and other keys also cancel. Another TX source can keep the rig keyed. A stop banner only describes the tune request; check actual RX status. This build's RF output/timeout/protective behaviour has not been experimentally qualified. Do not activate during receive-only familiarisation.

## 6. Plain keys, favourite keys and Shift MULTI

- **P1:** separate A/B/C assignments for SSB, CW, DATA/RTTY and FM/AM; changes automatically with mode. Initially seeded from stock assignments.
- **P2:** one universal bank (default WDH, DNR, MON). On RX, latch F then CLAR, or hold F and tap CLAR. P2 remains selected when changing modes; return to P1 to retrieve the new mode bank.
- **Shift:** independent shared A/B/C favourites, irrespective of normal page. Default KEY (04-01), HSP (16-01), BFO (11-07); existing assignments take precedence.

| To assign | Button sequence |
|---|---|
| Plain key to ordinary function | Choose the desired P1 mode/P2; tap F to its function page, highlight the desired function, hold A/B/C until assigned. |
| Plain key to numbered menu row | Hold F 2 s, highlight row in browse mode (not editing); tap A/B/C, read confirmation prompt, tap same letter again after ~¼ s while prompt visible. F exits. |
| Shift favourite to numbered menu | Hold F 2 s; highlight row without editing; hold A/B/C ~1 s until beep; F exits. |
| Shift favourite to supported F-list function | Highlight function; hold F and promptly tap A/B/C; confirmation closes list. |
| Shift MULTI | Highlight adjustable F-list function or editable menu row; hold F and promptly push MULTI. For dynamic power use MODS → PWR. |

To recall a numbered favourite, latch F then tap its letter. Power, keyer type and BFO open live editors; turn MULTI, then dismiss. Other menu rows open highlighted: push MULTI to edit, turn, push to save, F to exit. A function favourite executes the stock action immediately (including tuner functions). For Shift MULTI hold F while turning on RX; ordinary MULTI is unaffected. The upstream FK CAT interface supports discovering/reading/configuring these bindings; see [pinned favourite documentation](https://github.com/rwjblue/ft-891-patches/blob/000d069a22d8c38289a244d9cbc53d4264446051/patches/menu-favorites/README.md) for the guarded protocol.

## 7. Band, mode and tuning controls

- **Band up:** tap BAND. **Band down:** hold FAST and tap BAND. **Mode select:** hold BAND until MODE SELECT appears and release. Turn MULTI or the main dial; push MULTI or pause about half a second after moving to accept. F cancels, or wait three seconds untouched.
- **SSB sideband picker:** selecting SSB in VFO opens AUTO (centre), LSB (left), USB (right). Turn and confirm with MULTI or pause after movement; initial AUTO requires a push. Per-band/per-VFO sideband is remembered with 11-07 AUTO. A fixed 11-07 override applies globally. Choosing a sideband via picker clears that fixed override. AUTO selects the conventional sideband once, not continuously while tuning.
- **Smart Quick Dial:** tap MULTI on the normal VFO screen to arm coarse tuning; main dial fine tuning no longer cancels it. Second MULTI press focuses VFO-B, third returns to VFO-A Quick Dial. Adjustable function keys take over MULTI; tap MULTI to resume. Memory/MT handling stays stock.
- **Menu 14-01 QUICK DIAL:** AUTO (1 kHz SSB; 500 Hz CW/RTTY/DATA; stock AM/FM channel steps), 1/5/10/50/100/500 kHz. The main dial and MULTI have separate steps.
- **Main dial step menus 14-02 SSB, 14-03 AM, 14-05 CW/RTTY/DATA:** add 50 Hz, 100 Hz and 10 Hz/1 kHz options. With FAST, 50 Hz becomes grid-snapped 500 Hz; 100 Hz or 10 Hz/1 kHz becomes grid-snapped 1 kHz. Clarifier steps stay at most 10 Hz. FM dial menu remains stock.

## 8. Filters and clarifier

Set WIDTH (WDH), SHIFT (SFT), DNR, contour, manual/automatic notch and CW APF as usual. The patch preserves these and clarifier on/off/offset separately per band and VFO when changing band or using A/B. Stock mode-specific widths/shifts and existing NB, IPO/ATT, NAR, AGC and CW BK-IN records remain. Power/audio and most other menu settings are global unless recalled from a profile.

DATA-U/DATA-L now use a 3000 Hz default with WDH and NAR off; NAR still gives 300 Hz and manual width remains available.

**CLAR on normal RX (no popup):**
- Tap to toggle normal clarifier using saved Menu 05-18. Offset is preserved.
- Hold CLAR ~1 second when off to enter temporary TX clarifier (XIT). When on, hold to toggle RX/TX clarifier without changing saved 05-18. Look at CLAR RX/TX on the sub-display.
- With clarifier focus, hold MULTI to zero the offset. Short CLAR turns it off and removes temporary override. No new persistent XIT mode is saved.
- A band or VFO recall can restore its saved clarifier state. Always check offset and TX mode before transmitting.

## 9. Metering and voice memory

- Live DC voltage is shown at top right on the operating screen; CAT RM8; reads decivolts. It is a supply reading, not a battery-capacity gauge.
- Tap F to the stock MTR function; choose the primary TX meter as usual (MULTI). In TX the secondary is automatic: PO→SWR, SWR→PO, ALC→PO, COMP→ALC, ID→PO. The RX sub-VFO/clarifier/memory line returns in receive. No additional meter menu.
- **Voice memory repeat (experimental TX feature):** CH1–CH5 assignments on the normal A/B/C keys have the usual short-press playback (local review with PB off; transmit with PB on). Source adds a roughly one-second hold in idle simplex SSB with PB on and nonzero 04-04 BEACON INTERVAL: immediately requests TX and up to five additional repeats, with listening gaps and RP status. A fresh key input, main dial or MULTI movement, or interfering TX conditions cancel the repeat. Shift favourites remain one-shot. Do not arm repeat during receive-only demonstration. This feature is simulator-only, not validated for on-air use.

The added RM8, VS and FK CAT behaviour is described by the pinned patch sources; do not assume that the stock CAT manual documents these extensions.

## 10. Exact build coverage

Check numbered Menu **18-01 MAIN** for `03TGG00007`; read-only CAT `VS;` also reports the build identity. A matching identity alone is not proof of complete firmware contents. The RC2 installer uses stock MAIN 01-10, PANEL 01-01, DSP 02-05; its selected patch plan modifies MAIN and PANEL, leaving DSP untouched.

The 24 enabled patches are covered as follows:

| Group | Selected patch IDs |
|---|---|
| MODS / setup | function-pages, profiles, quick-tune, dynamic-power |
| Keys | key-bus (RFL latch), menu-favorites, shift-multi, softkey-pages |
| Tuning / receive | bandupdown, mode-select, smart-quick-dial, vfo-dial-steps, band-filters, data-wide-default, clar-xit |
| Meter / TX features | voltmeter, dual-tx-meter, voice-memory-repeat |
| Infrastructure (no independent control) | display-bus, lifecycle-bus, tx-bus, badge-bus |
| Identity / update | build-version, panel-relay (MAIN's PANEL-update forwarding; no normal-use control) |

Not selected: separate scope/CAT spectrum, automatic SWR sweep/plot/replay, meter peak holds, ATAS tune/CAT tune, US 60 m VFO extension, waitdefer, modekeys, quickdial_fine, ifshift_preserve or scratch-bus. The normal stock scope/tuner remain available; this list does not promise the optional upstream additions.

**Source and credit:** [N1RWJ distribution 8 manifest](https://github.com/rwjblue/ft-891-firmware-study/blob/78a1d35c559450dc087cc6b90f501c065210ea41/data/firmware-distributions/8.json), [pinned N1RWJ patch guides](https://github.com/rwjblue/ft-891-patches/tree/000d069a22d8c38289a244d9cbc53d4264446051/patches), [pinned 891flash community patch catalog](https://github.com/rwjblue/891flash/tree/e0cc5c8e1636eb0aa4453fdbc99e3900e5b0dc6e/patches), and [RFL source diff](https://github.com/RadioFirmwareLab/FT-891-Open-Firmware-Mods/blob/main/source/latch-only.diff). All source documentation was checked against the RC2 recipe: 23 unchanged distribution patches and the RFL replacement key-bus. Credit to N1RWJ / Robert Jackson, Franco Venturi and 891flash contributors. RFL is independent of Yaesu and N1RWJ. Existing MIT notices remain in the repository.

## Reference manuals and illustration credits

These links are for deeper reference only; the operating sequences and control positions needed above are included directly in this guide. Yaesu reserves reproduction rights in its manuals; no original manual artwork is reproduced. The four RFL diagrams are independent functional drawings/sequence charts, and the MODS image is an actual photograph of the radio. No simulator LCD images are used.

- [Operating Manual — front panel controls, printed pages 17–21](https://www.yaesu.com/Files/4CB893D7-1018-01AF-FA97E9E9AD48B50C/FT-891_OM_ENG_EH065H201_1611A-BO-2.pdf#page=19): control 17 is the small, lower-left MULTI knob; 14 is the large right-hand MAIN DIAL; 11 is F, 12 is A/B/C, 13 is CLAR. BAND and FAST are on top.
- [Quick Manual — actual front-panel overview](https://www.yaesu.com/Files/4CB893D7-1018-01AF-FA97E9E9AD48B50C/FT-891_QM_ENG_EH065H550.pdf#page=1): stock navigation and button operation.
- [Advance Manual — FUNCTION-1 and WIDTH illustration, page 30](https://www.yaesu.com/Files/4CB893D7-1018-01AF-FA97E9E9AD48B50C/FT-891_Advance_Manual_ENG_1806-F.pdf#page=30) and [tuning menu, page 72](https://www.yaesu.com/Files/4CB893D7-1018-01AF-FA97E9E9AD48B50C/FT-891_Advance_Manual_ENG_1806-F.pdf#page=72): stock function displays and menu settings.
- [CAT Operation Reference Book (1909-C)](https://www.yaesu.com/Files/4CB893D7-1018-01AF-FA97E9E9AD48B50C/FT-891_CAT_OM_ENG_1909-C.pdf): stock serial commands; additional commands are documented by the firmware project.
- [Official FT-891 product downloads](https://public2024.yaesu.com/product-detail.aspx?CatName=HF+Transceivers%2FAmplifiers&Model=FT-891): manuals, front-panel photograph and official firmware update instructions.
