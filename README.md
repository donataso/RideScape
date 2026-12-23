# RideScape

Indoor bike trainer in the browser. Ride GPX routes on a smart trainer, with a map, elevation and Google Street View.

RideScape is a client-only, offline-capable PWA. All data stays in the browser.

## Features

- Smart trainer control through Bluetooth FTMS. Route grade sets the resistance.
- Heart rate monitors through Bluetooth.
- Zwift Ride controllers: virtual shifting and buttons.
- GPX route import, route map, elevation profile and personal records.
- Street View along the route. Drag to look around while you ride.
- Explore mode: pick a point on the map and ride from there in Street View. Choose the road at junctions with the on-screen arrows, the keyboard arrow keys or the Zwift Ride direction buttons. Turn around at any time.
- Terrain grade and elevation in explore mode.
- Activity history with charts. Export as `.fit`.
- Backup and restore of settings, routes and activities as JSON.
- Metric and imperial units. Light and dark theme.

## Requirements

- A browser with Web Bluetooth: Chrome, Edge, Opera or Samsung Internet. Firefox, Safari and all iOS browsers do not support it.
- Optional: a Google Maps API key for Street View and explore mode, with the Map Tiles API enabled. Set it in Settings. Google can charge for use above its free quota.
- Street View, explore mode and maps need a network connection.

## Use

Open <https://donataso.github.io/RideScape/>, or run it locally (see below). Install it as an app from the browser menu to use it offline.

## Development

You need Docker and `make`. Node tooling runs in Docker.

```bash
make install
```

```bash
make dev
```

`make dev` builds with `DEBUG=true`. Device simulators show only in a DEBUG build.

| Command | Purpose |
| --- | --- |
| `make test` | Run the tests |
| `make lint` | Run ESLint and the `NOTICE.md` check |
| `make lint-fix` | Fix ESLint findings |
| `make notice` | Generate `NOTICE.md` after a dependency change |

Logic is in `src/core`, with tests. Screens are in `src/screens`. See [AGENTS.md](AGENTS.md) for code and UI conventions, and [CONTRIBUTING.md](CONTRIBUTING.md) before you submit a change.

## ANT+ heart rate bridge

`hr-proxy/` holds a config for an nRF52840 dongle. It receives an ANT+ heart rate monitor and sends it as a Bluetooth heart rate device. This needs the nRF Connect SDK with the ANT add-on and `nrfutil`.

```bash
make hr-proxy
```

Press the dongle's RESET button, then:

```bash
make hr-proxy-flash
```

## Data sources

- Maps: [OpenFreeMap](https://openfreemap.org), with OpenStreetMap data.
- Street View: Google Map Tiles API.
- Terrain elevation: [Mapterhorn](https://mapterhorn.com/attribution).

## License

AGPL-3.0-or-later. See [LICENSE](LICENSE). Third-party notices are in [NOTICE.md](NOTICE.md).
