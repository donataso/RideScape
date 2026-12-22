# Standalone bike computer

> Idea file, not documentation. It will be refactored or removed.

USB-powered device that controls the trainer and shows live data without a phone or PC. The web app does config, GPX upload and FIT export.

## Hardware
- nRF52840 board with QSPI flash (for example, Seeed XIAO nRF52840).
- 160×128 SPI TFT (ST7735). Size not final.
- USB power. No battery, no RTC.

## Firmware
- Zephyr (nRF Connect SDK) with Garmin's ANT for nRF Connect SDK.
- BLE central to sensors and BLE peripheral to the web app at the same time.
- ANT+ at the same time as BLE.
- LittleFS on QSPI flash.

## Devices
- FTMS trainer (BLE): Indoor Bike Data, Control Point (simulation grade, wheel circumference).
- Zwift Ride controllers (BLE): left and right, each on its own connection. The side comes from the advertised manufacturer data (company ID `0x094A`, device type `0x08` left, `0x07` right), so the scan puts each controller in the correct slot.
- HR: ANT+ and BLE.

## Ride
- Grade is set manually, as in the web app free ride. Virtual gearing is ported from `src/core/gearing.ts` and `src/core/shifting.ts`.
- GPX routes: the web app parses the GPX and uploads a binary distance/elevation profile.

## Screen
- Toolbar with icons K (trainer), Z (left controller), Z (right controller), heart (HR). Red: not connected. Green: connected.
- Below the toolbar, a 2×2 grid of large digits: power, HR, cadence, ride time.

## Connecting
- At power-on, connect to the saved devices. Search only for the types that are not found.
- Auto-connect setting, on by default: connect to the strongest-RSSI device of each missing type and save it.
- Pairing from the web app: the web app sends a scan command, the device returns the results, the user selects one, and the device saves it.

## HR source
- Prefer ANT+. BLE HR stays connected in the background.
- If the active source sends no data for 3 s, change to the other source if it sends data.
- Do not change back unless the new source also drops.
- Detect a BLE dropout from missing notifications, not from the disconnect event.

## Recording
- The device stores raw samples (power, cadence, HR, speed, grade) and each ride's start as an uptime value.
- The web app downloads the samples and builds the FIT file with `src/core/activity/fit.ts`.
- Start time = web app clock − device uptime + ride start uptime. After a power cycle, the user enters the start date and time in the web app.

## Web app link
- Custom BLE config service: settings, scan, pairing.
- MCUmgr over BLE: file upload and download, firmware update.

## Proxy protocol
In proxy mode the web app connects only to the device. UUIDs and bit values are defined in `src/core/setups/ridescape.ts`.

- Advertise `PROXY_SERVICE`. Also serve standard FTMS and HRS on the same connection.
- FTMS: Indoor Bike Data is forwarded from the trainer. Control Point accepts Request Control, Start, Set Simulation and Set Wheel Circumference, and always answers success. The device keeps the latest values and sends them to the trainer, also after the trainer reconnects. The web app does the virtual gearing.
- HRS: Heart Rate Measurement from the active HR source.
- Custom service `PROXY_SERVICE`. All its characteristics need an encrypted link, so the first read starts pairing. Pair once in the OS (Chrome on Linux and Windows cancels passkey entry), with the passkey shown on the device screen. Chrome then uses the bond.
  - `STATUS_CHAR` (read, notify): 1 byte, bit set = downstream device connected. Bits: `LINK_BITS`. The web app reads it first.
  - `KEYPAD_CHAR` (notify): 7 bytes, sent when a controller state changes.
    - byte 0: side, index in `KEYPAD_SIDES`.
    - bytes 1–4: button bits, uint32 LE, 1 = pressed. Bits: `BUTTON_BITS` in `src/core/zwift-ride.ts`.
    - byte 5: left brake, int8, −100–100.
    - byte 6: right brake, int8, −100–100.
  - `SETTINGS_CHAR` (read, write): format not defined yet.
