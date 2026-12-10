# Street View trainer app – notes

Goal: ride any route with Google Street View on Kickr Core 2 + Zwift Ride. Linux, preferably platform agnostic.

## TODO


### Devices and controls (`core/sim`, `core/shifting.ts`, `core/zwift-ride.ts`, `app/store.ts`)
* UI to set what each Zwift Ride button does.

### Map, elevation and Street View sources (new code)
* option to select maps and elevation sources? there are people who do not want to use google
* in exploration mode, should be possible to increase speed with buttons or on screen slider. what to do with fit file then?

### Storage (`core/idb-store.ts`, `core/backup.ts`)
* Save settings/routes/activities in your google drive (or google games profile?)

### Project and build (`public/`, `index.html`, repo)

## Elevation look-ahead
Goal: resistance not jerky on network or trainer lag.
- Planned route: prefetch elevation for whole route at start. No network calls during ride.
- Trainer: send FTMS grade at steady rate, interpolated from current distance.
