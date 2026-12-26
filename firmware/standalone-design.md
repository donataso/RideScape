# Standalone bike computer

> Idea file, not documentation. It will be refactored or removed.

USB-powered device that controls the trainer and shows live data without a phone or PC. The web app does config, GPX upload and FIT export.

## Hardware
- nRF52840 Pro Micro (nice!nano v2 clone), Zephyr board `promicro_nrf52840`. No external flash.
- 160×128 SPI TFT (ST7735S). BL wired to 3.3 V, always on.
- USB power. No battery, no RTC.

## Firmware
- nRF Connect SDK with Garmin's ANT for nRF Connect SDK.
- BLE central to sensors and BLE peripheral to the web app at the same time.
- ANT+ at the same time as BLE.
- Factory Adafruit UF2 bootloader, board variant `promicro_nrf52840/nrf52840/uf2`. LittleFS in the storage partition.
- Flashing over USB: a 1200-baud touch makes the app reboot into the UF2 drive, and `scripts/flash.py` copies the image.
- `scripts/serial_dfu.py`: first flash of a board whose app only starts the bootloader's serial DFU.

## Devices
- FTMS trainer (BLE): Indoor Bike Data, Control Point (simulation grade, wheel circumference).
- Zwift Ride controllers (BLE): left and right, each on its own connection. The side comes from the advertised manufacturer data (company ID `0x094A`, device type `0x08` left, `0x07` right), so the scan puts each controller in the correct slot.
- HR: ANT+ and BLE.

## Ride
- Grade is set manually, as in the web app free ride. Virtual gearing is ported from `src/core/gearing.ts` and `src/core/shifting.ts`.
- GPX routes: the web app parses the GPX and uploads a binary distance/elevation profile.

## Screen
- Toolbar with icons K (trainer), Z (left controller), Z (right controller), heart (HR). Red: not connected. Green: connected.
- Battery icon in the toolbar, measured on VDDH through the divider inside the nRF52840. Red: low. Full and green: USB power, when the battery cannot be measured.
- Below the toolbar, one of the metric screens. Left/right on the left controller goes through them, also while the web app is connected:
  - power, HR, cadence, ride time
  - speed, distance, ascent, descent
  - averages: power, HR, cadence, speed
  - live chart of power and HR, with the default HR zone colours of the web app
  - device: battery level, battery voltage, average current and time left, both estimated from the discharge since power-on. The current needs the battery capacity from the settings
  - Bluetooth: device name, web app connection, name and signal strength (dBm) of each connected BLE device
- To add a screen, add a line to `screens` in `src/display.c`: four metrics for a grid, or an own draw function.

## Connecting
- At power-on, connect to the saved devices. Search only for the types that are not found.
- Auto-connect setting, on by default: connect to the strongest-RSSI device of each missing type and save it.
- Pairing from the web app: the web app sends a scan command, the device returns the results, the user selects one, and the device saves it and connects.

## HR source
One HR source hides ANT+ and BLE. Both stay connected.
- Report each ANT+ message.
- When no ANT+ message has arrived for 1 s, report each BLE notification.
- When no data has arrived from either for 3 s, show no HR.

## Recording
- Ride header: start as an uptime value.
- Samples: power, cadence, HR and trainer speed at 1 s, delta-compressed. Grade only when it changes. Format: `lib/ride_codec.h`, decoder in `src/core/setups/ridescape-rides.ts`.
- No samples while the timer is stopped, only the length of the pause. An auto-pause drops the idle samples before it.
- Data goes to flash at an interval (`FLUSH_MS`), so a power loss keeps the ride up to there.
- When storage is full, downloaded rides are deleted first, then the oldest.
- The device also records while the web app is connected. Duplicates are not merged.
- The web app downloads the ride into Activities, which builds the FIT file. The ride stays on the device, marked as downloaded.
- Start time = web app clock − device uptime + ride start uptime. After a power cycle, the user enters the start date and time in the web app.

## Web app link
- `PROXY_SERVICE`: settings, scan, pairing, stored rides.

## Proxy protocol
In proxy mode the web app connects only to the device. UUIDs and bit values are defined in `src/core/setups/ridescape.ts`.

- Advertise `PROXY_SERVICE`. Also serve standard FTMS and HRS on the same connection.
- FTMS: Indoor Bike Data is forwarded from the trainer. Control Point accepts Request Control, Start, Set Simulation and Set Wheel Circumference, and always answers success. The device keeps the latest values and sends them to the trainer, also after the trainer reconnects. The web app does the virtual gearing.
- HRS: Heart Rate Measurement from the HR source.
- Custom service `PROXY_SERVICE`. No encryption or pairing; the web app connects directly. A new web connection replaces the old one.
  - `STATUS_CHAR` (read, notify): 1 byte, bit set = downstream device connected. Bits: `LINK_BITS`. The web app reads it first.
  - `KEYPAD_CHAR` (notify): 7 bytes, sent when a controller state changes.
    - byte 0: side, index in `KEYPAD_SIDES`.
    - bytes 1–4: button bits, uint32 LE, 1 = pressed. Bits: `BUTTON_BITS` in `src/core/zwift-ride.ts`.
    - byte 5: left brake, int8, −100–100.
    - byte 6: right brake, int8, −100–100.
  - Slot = index in `PAIR_SLOTS`. Address = type byte, then 6 bytes LE.
  - `SETTINGS_CHAR` (read, write, notify): flags (`SETTINGS_AUTOCONNECT`), ANT+ HR device number (uint16 LE, `ANT_ANY_STRAP` = any), ANT+ HR device number in use (uint16 LE, 0 = none; ignored on write), battery capacity (uint16 LE, mAh, 0 = unknown).
  - `PAIRED_CHAR` (read, notify): records of slot, address (all zero = none), name length, name. A read gives all slots; a notification gives the changed slot.
  - `PAIRING_CHAR` (write, notify): commands `PAIRING_OP` scan (slot), stop, select (slot, address), forget (slot). Select and forget disconnect the slot's current device. Notifications: scan result (slot, RSSI int8, address, name) for devices of the slot's type, repeated with a live RSSI; `scanEnded` when the scan stops (timeout, stop, select or web disconnect).
  - `RIDES_CHAR` (write, notify): commands `RIDES_OP` list, read (id), delete (id), set downloaded (id); id is uint32 LE. Each reply starts with its op, and `done` (op, `RIDES_STATUS`) ends it. The ride being recorded is not listed.
    - list record: id, flags (downloaded, start known), age in s, duration in s, size in bytes (all uint32 LE, flags 1 byte).
    - read: the file in pieces, in order.

## Open questions
- BLE OTA: no MCUboot, so OTA must use the bootloader's BLE DFU (legacy Nordic DFU) from the web app.
- A BLE DFU may write the new image over the storage partition (not checked in the bootloader).
