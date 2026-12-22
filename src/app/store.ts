// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ActivityController } from '@/core/activity/controller';
import { workJ } from '@/core/activity/energy';
import type { RideMetricId } from '@/core/ride-metrics';
import { elevationChange } from '@/core/activity/fit';
import { ActivityHistory, type ActivityDetails, type ActivityEntry } from '@/core/activity/history';
import { ActivityPersistence } from '@/core/activity/persistence';
import type { Podiums } from '@/core/activity/route-records';
import { AUTO_PAUSE_DELAY_S, Recorder, type ActivitySnapshot, type ExploreRef, type ProfilePoint, type RecorderState } from '@/core/activity/recorder';
import { decodeBackup, encodeBackup, type ImportMode } from '@/core/backup';
import { canRestoreDevices, isBluetoothAvailable } from '@/core/ble';
import { DATABASES, type DatabaseKey } from '@/core/databases';
import { NO_BRAKES, type BikeData, type Brakes, type ButtonEvent, type Controller, type HeartRateSource, type Status, type Trainer } from '@/core/device';
import { FtmsTrainer } from '@/core/ftms';
import { HeartRateMonitor } from '@/core/hrs';
import { hrZoneSettings, hrZones, validHrZones, type HrZones, type HrZoneSettings } from '@/core/hr-zones';
import { IndexedDbStore, KeyedIndexedDbStore } from '@/core/idb-store';
import { Odometer } from '@/core/odometer';
import { fetchElevations, routeOf } from '@/core/route/elevation';
import { parseGpx } from '@/core/route/gpx';
import { RouteLibrary, type RouteRecord } from '@/core/route/library';
import { RouteRide, type RidePosition } from '@/core/route/ride';
import { Route } from '@/core/route/route';
import { ROUTE_SETTINGS_DEFAULTS, validSmoothingM, type RouteEnd, type RouteSettings } from '@/core/route/settings';
import type { DateFormat, TimeFormat, Units } from '@/core/format';
import { Settings } from '@/core/settings';
import { createShifter, DEFAULT_BIKE_ID, DEFAULT_BIKE_NAME, isValidBike, shiftingSetup, type Bike } from '@/core/bike';
import type { GearView, Shifter, ShiftSide } from '@/core/gearing';
import { SHIFTING_MODELS, type ShiftingModel } from '@/core/shifting';
import { Signal } from '@/core/signal';
import { SIM_ID_PREFIX } from '@/core/sim/connection';
import { LEFT_KEYS, RIGHT_KEYS, SimController } from '@/core/sim/controller';
import { SimHeartRate } from '@/core/sim/heart-rate';
import { SimSession } from '@/core/sim/session';
import { SimTrainer } from '@/core/sim/trainer';
import { DeviceSlot, type Connectable } from '@/core/slot';
import { Terrain } from '@/core/terrain';
import { ScreenWakeLock } from '@/core/wake-lock';
import { ZwiftRide } from '@/core/zwift-ride';
import { loadMapterhornTile } from '@/lib/mapterhorn';
import { LinkExplorer, type ExplorerState, type Turn } from '@/lib/street-view/link-explorer';
import type { LatLon } from '@/lib/street-view/stops';
import { TilesClient } from '@/lib/street-view/tiles-client';
import { ExploreCourse, type ExploreStart } from './explore';

export const GRADE_MIN = -10;
export const GRADE_MAX = 20;
export const LIVE_WINDOW_S = 180;

export type Theme = 'system' | 'light' | 'dark';
export type { DateFormat, TimeFormat, Units } from '@/core/format';
export type RideView = 'streetView' | 'map';
export type RideLayout = 'hud' | 'split';
export type MapOrientation = 'north' | 'heading';
/** Source of the grade when exploring. */
export type ExploreElevation = 'terrain' | 'manual';
export type SlotKey = 'trainer' | 'hrm' | 'rideLeft' | 'rideRight';

interface AppSettings extends RouteSettings, Partial<HrZoneSettings> {
  trainerId?: string;
  hrmId?: string;
  rideLeftId?: string;
  rideRightId?: string;
  startAltitudeM?: number;
  /** Undefined = keep recording. */
  autoPauseDelayS?: number | null;
  manualResume?: boolean;
  autoStopMin?: number;
  selectedRouteId?: string;
  theme?: Theme;
  units?: Units;
  timeFormat?: TimeFormat;
  dateFormat?: DateFormat;
  googleApiKey?: string;
  rideView?: RideView;
  rideLayout?: RideLayout;
  autoFullscreen?: boolean;
  hiddenTiles?: RideMetricId[];
  mapOrientation?: MapOrientation;
  exploreElevation?: ExploreElevation;
  shiftingModelId?: string;
  bikes?: Bike[];
  bikeId?: string;
}

export type Slot = Pick<DeviceSlot<Connectable>, 'active' | 'real' | 'sim' | 'connectReal' | 'connectSim' | 'restore'> & {
  readonly changed: { on(listener: () => void): () => void };
};

export interface DeviceView {
  status: Status;
  name: string;
  known: boolean;
  sim: boolean;
}

export interface ActivityView {
  state: RecorderState;
  timerMs: number;
  distanceM: number;
  ascentM: number;
  descentM: number;
  workJ?: number;
  autoPaused: boolean;
  recovered: boolean;
}

export interface LivePoint {
  t: number;
  power?: number;
  hr?: number;
}

export interface AppState extends HrZoneSettings {
  hrZones: HrZones;
  bike: BikeData;
  heartRate?: number;
  grade: number;
  trainerGrade: number;
  /** No route or terrain sets the grade. */
  manualGrade: boolean;
  simPower: number;
  simActive: boolean;
  lastButton?: ButtonEvent;
  brakes: Brakes;
  gear: GearView;
  ratio: number;
  shiftingModelId: string;
  bikes: Bike[];
  bikeId: string;
  devices: Record<SlotKey, DeviceView>;
  activity: ActivityView;
  activityActive: boolean;
  routes: readonly RouteRecord[];
  selectedRouteId?: string;
  /** Ids of routes that wait for terrain elevation. */
  elevationLoading: readonly string[];
  route?: Route;
  ride?: RouteRide;
  ridePosition?: RidePosition;
  exploreStart?: ExploreStart;
  /** Set while an exploration activity runs. */
  explorer?: LinkExplorer;
  explore: ExplorerState;
  /** Terrain grade of the explored road; undefined while not known. */
  exploreGrade?: number;
  /** Positions ridden before the exploration was restored. */
  riddenTrack: (LatLon & { distanceM: number })[];
  /** Ridden and known road ahead of an exploration. */
  exploreProfile: ProfilePoint[];
  routeSmoothingM: number;
  routeEnd: RouteEnd;
  startAltitudeM: number;
  autoPauseDelayS: number | null;
  manualResume: boolean;
  autoStopMin: number;
  historyVersion: number;
  /** Best full-route times per route. */
  podiums: Podiums;
  saving: boolean;
  /** Just saved; Activities opens its preview. */
  savedActivity?: ActivityEntry;
  live: LivePoint[];
  theme: Theme;
  units: Units;
  timeFormat: TimeFormat;
  dateFormat: DateFormat;
  googleApiKey: string;
  rideView: RideView;
  rideLayout: RideLayout;
  autoFullscreen: boolean;
  hiddenTiles: readonly RideMetricId[];
  mapOrientation: MapOrientation;
  exploreElevation: ExploreElevation;
}

/** Riding time of explored road kept ahead. */
const EXPLORE_AHEAD_S = 3;

const SHIFTS: Partial<Record<ButtonEvent['button'], [ShiftSide, number]>> = {
  shiftUpLeft: ['left', 1],
  shiftUpRight: ['right', 1],
  shiftDownLeft: ['left', -1],
  shiftDownRight: ['right', -1],
};

const SLOT_SETTING: Record<SlotKey, 'trainerId' | 'hrmId' | 'rideLeftId' | 'rideRightId'> = {
  trainer: 'trainerId',
  hrm: 'hrmId',
  rideLeft: 'rideLeftId',
  rideRight: 'rideRightId',
};

function bikesState(s: AppSettings) {
  const bikes = (s.bikes ?? []).filter(isValidBike);
  return { bikes, bikeId: bikes.some((b) => b.id === s.bikeId) ? s.bikeId! : DEFAULT_BIKE_ID };
}

const hrZoneState = (s: Partial<HrZoneSettings>) => {
  const zones = hrZoneSettings(s);
  return { ...zones, hrZones: hrZones(zones) };
};

const settingsState = (s: AppSettings) => ({
  ...bikesState(s),
  ...hrZoneState(s),
  shiftingModelId: SHIFTING_MODELS.some((m) => m.id === s.shiftingModelId) ? s.shiftingModelId! : SHIFTING_MODELS[0].id,
  routeSmoothingM: s.routeSmoothingM,
  routeEnd: s.routeEnd,
  startAltitudeM: s.startAltitudeM ?? 0,
  autoPauseDelayS: s.autoPauseDelayS === undefined ? AUTO_PAUSE_DELAY_S : s.autoPauseDelayS,
  manualResume: s.manualResume ?? false,
  autoStopMin: s.autoStopMin ?? 0,
  theme: s.theme ?? 'system',
  units: (s.units === 'imperial' ? 'imperial' : 'metric') as Units,
  timeFormat: (s.timeFormat === '24h' || s.timeFormat === '12h' ? s.timeFormat : 'system') as TimeFormat,
  dateFormat: (s.dateFormat === 'ymd' || s.dateFormat === 'dmy' || s.dateFormat === 'mdy' ? s.dateFormat : 'system') as DateFormat,
  googleApiKey: s.googleApiKey ?? '',
  rideView: s.rideView ?? 'streetView',
  rideLayout: s.rideLayout ?? 'hud',
  autoFullscreen: s.autoFullscreen ?? false,
  hiddenTiles: s.hiddenTiles ?? [],
  mapOrientation: (s.mapOrientation === 'heading' ? 'heading' : 'north') as MapOrientation,
  exploreElevation: (s.exploreElevation === 'manual' ? 'manual' : 'terrain') as ExploreElevation,
});

const gearingChanged = (a: Bike, b: Bike) =>
  a.shiftMode !== b.shiftMode || a.chainrings.join() !== b.chainrings.join() || a.cassette.join() !== b.cassette.join();

const strongest = (values: number[]) => values.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
export const reconnectable = (view: DeviceView) => view.known && !view.sim && view.status === 'disconnected';

const restorable = (id?: string): id is string => !!id && !id.startsWith(SIM_ID_PREFIX);

function sessionStorageOrUndefined(): Storage | undefined {
  try {
    return import.meta.env.DEBUG ? window.sessionStorage : undefined;
  } catch {
    return undefined;
  }
}

export class AppStore {
  readonly changed = new Signal<void>();
  readonly errors = new Signal<string>();
  readonly bluetooth = isBluetoothAvailable();
  restoreHint = false;

  readonly settings = new Settings<AppSettings>(new IndexedDbStore(DATABASES.settings, 'settings'), ROUTE_SETTINGS_DEFAULTS);
  saved: AppSettings = { ...ROUTE_SETTINGS_DEFAULTS };
  /** Settings are loaded. */
  readonly ready: Promise<void>;
  shifter: Shifter = createShifter(undefined);
  readonly odometer = new Odometer();
  readonly simTrainer = new SimTrainer();
  readonly simSession = new SimSession(sessionStorageOrUndefined());
  readonly slots: Record<SlotKey, Slot>;
  readonly trainers = new DeviceSlot<Trainer>(new FtmsTrainer(), this.simTrainer);
  readonly hrms = new DeviceSlot<HeartRateSource>(new HeartRateMonitor(), new SimHeartRate(() => this.state.bike.powerW ?? 0));
  readonly rideLeft = new DeviceSlot<Controller>(new ZwiftRide('left'), new SimController('Ride left', LEFT_KEYS));
  readonly rideRight = new DeviceSlot<Controller>(new ZwiftRide('right'), new SimController('Ride right', RIGHT_KEYS));
  readonly recorder = new Recorder();
  readonly activity: ActivityController;
  readonly library: RouteLibrary;
  readonly history = new ActivityHistory(
    new KeyedIndexedDbStore<ActivityEntry>(DATABASES.activities, 'activities'),
    new KeyedIndexedDbStore<ActivityDetails>(DATABASES.activities, 'activityDetails'),
  );
  readonly wakeLock = new ScreenWakeLock();

  state: AppState;
  #brakesBySlot: Brakes[] = [{ ...NO_BRAKES }, { ...NO_BRAKES }];
  #shiftingModel?: ShiftingModel;
  #routeKey = '';
  #exploreCourse?: ExploreCourse;
  readonly #terrain = new Terrain(loadMapterhornTile);
  readonly #exploreTerrain = () => (this.state.exploreElevation === 'terrain' ? this.#terrain : undefined);
  #sentGrade?: number;
  #started = false;

  constructor() {
    this.slots = { trainer: this.trainers, hrm: this.hrms, rideLeft: this.rideLeft, rideRight: this.rideRight };
    const device: DeviceView = { status: 'disconnected', name: '', known: false, sim: false };
    this.state = {
      bike: {},
      grade: 0,
      trainerGrade: 0,
      manualGrade: true,
      elevationLoading: [],
      simPower: this.simTrainer.powerW,
      simActive: false,
      brakes: { ...NO_BRAKES },
      gear: this.shifter.view,
      ratio: this.shifter.ratio,
      ...settingsState(this.saved),
      devices: { trainer: device, hrm: device, rideLeft: device, rideRight: device },
      activity: { state: 'idle', timerMs: 0, distanceM: 0, ascentM: 0, descentM: 0, autoPaused: false, recovered: false },
      activityActive: false,
      routes: [],
      explore: {},
      riddenTrack: [],
      exploreProfile: [],
      historyVersion: 0,
      podiums: {},
      saving: false,
      live: [],
    };

    this.#unsubscribeShifter = this.shifter.changed.on((ratio) => this.#set({ gear: this.shifter.view, ratio }));

    for (const key of Object.keys(this.slots) as SlotKey[]) {
this.#track(key);
}

    for (const t of [this.trainers.real, this.trainers.sim]) {
      t.data.on((d) => {
        if (this.trainers.active !== t) {
return;
}
        this.#set({ bike: { ...this.state.bike, ...d, distanceM: this.odometer.update(d, performance.now()) } });
        this.activity.track();
      });
      t.error.on((e) => this.errors.emit(e.message));
    }
    for (const h of [this.hrms.real, this.hrms.sim]) {
      h.heartRate.on((v) => {
        if (this.hrms.active === h) {
this.#set({ heartRate: v });
}
      });
    }
    this.trainers.changed.on((t) => {
      this.odometer.reset();
      this.#set({ bike: {}, simActive: t === this.simTrainer });
    });
    this.hrms.changed.on(() => this.#set({ heartRate: undefined }));
    [this.rideLeft, this.rideRight].forEach((slot, i) => {
      for (const c of [slot.real, slot.sim]) {
        c.buttons.on((e) => this.#onButton(slot, c, e));
        c.brakes.on((b) => {
          if (slot.active === c) {
this.#setBrakes(i, b);
}
        });
      }
      slot.changed.on(() => this.#setBrakes(i, { ...NO_BRAKES }));
    });

    this.activity = new ActivityController(
      this.recorder,
      new ActivityPersistence(new IndexedDbStore<ActivitySnapshot>(DATABASES.activities, 'activity')),
      () => ({
        speedKmh: this.state.bike.speedKmh,
        powerW: this.state.bike.powerW,
        cadenceRpm: this.state.bike.cadenceRpm,
        distanceM: this.state.bike.distanceM,
        heartRate: this.state.devices.hrm.status === 'connected' ? this.state.heartRate : undefined,
        gradePercent: this.state.trainerGrade,
      }),
    );
    this.activity.changed.on(() => {
      const { state, autoPaused } = this.recorder;
      if (state === 'idle' && this.#exploreCourse) {
        this.#exploreCourse = new ExploreCourse(this.#exploreTerrain, this.#exploreCourse.start);
        this.#set({ explorer: undefined, explore: {}, riddenTrack: [] });
      }
      this.#advanceExplorer();
      const startAltitudeM = this.#exploreCourse?.startAltitudeM;
      if (startAltitudeM !== undefined) {
        this.recorder.correctStartAltitude(startAltitudeM);
      }
      const { records, pauses, profile = [] } = this.recorder.snapshot();
      const elevation = elevationChange(records);
      this.simTrainer.riding = state === 'recording' || (state === 'paused' && autoPaused);
      this.#set({
        exploreGrade:
          state === 'recording' || state === 'paused'
            ? (this.#exploreCourse?.gradePercentAt(this.recorder.distanceM) ?? this.state.exploreGrade)
            : undefined,
        exploreProfile: this.#exploreCourse?.elevationProfile(profile) ?? [],
        activity: {
          state: this.recorder.state,
          timerMs: this.recorder.timerMs(),
          distanceM: this.recorder.distanceM,
          ascentM: elevation.ascent,
          descentM: elevation.descent,
          workJ: workJ({ records, pauses }),
          autoPaused: this.recorder.autoPaused,
          recovered: this.activity.recovered,
        },
      });
    });

    this.library = new RouteLibrary(new KeyedIndexedDbStore<RouteRecord>(DATABASES.routes, 'routes'));
    this.library.changed.on(() => {
      this.#save({ selectedRouteId: this.library.selectedId });
      if (this.library.selectedId) {
        this.#exploreCourse = undefined;
      }
      this.#set({
        routes: this.library.routes,
        selectedRouteId: this.library.selectedId,
        ...(this.library.selectedId && { exploreStart: undefined }),
      });
    });
    this.activity.started.on(() => {
      void this.run(() => this.library.markRidden(this.recorder.activityRoute?.id));
      void this.#startExplorer();
    });
    this.#derive();
    this.ready = this.settings.load().then((s) => {
      this.#applySettings(s);
      this.restoreHint =
        this.bluetooth && !canRestoreDevices() && [s.trainerId, s.hrmId, s.rideLeftId, s.rideRightId].some(restorable);
    });
  }

  /** Loads stored data and restores devices. Runs once. */
  start(): void {
    if (this.#started) {
return;
}
    this.#started = true;
    setInterval(() => this.#sampleLive(), 1000);
    void this.run(async () => {
      await this.ready;
      await this.library.load(this.saved.selectedRouteId);
      await this.#recoverActivity();
      await this.#refreshPodiums();
    });
    void this.ready.then(() => {
      const sims = this.simSession.active();
      for (const key of Object.keys(this.slots) as SlotKey[]) {
        const id = this.saved[SLOT_SETTING[key]];
        if (sims.includes(key)) {
void this.run(() => this.slots[key].connectSim());
} else if (restorable(id)) {
void this.slots[key].restore(id).catch(() => undefined);
}
      }
    });
  }

  async backup(key: DatabaseKey): Promise<string> {
    return encodeBackup(key, await DATABASES[key].dump());
  }

  /** Throws when the file is not a valid backup of `key`. */
  async restore(key: DatabaseKey, text: string, mode: ImportMode): Promise<void> {
    await DATABASES[key].load(decodeBackup(key, text), key === 'settings' ? 'replace' : mode);
    if (key === 'settings') {
      this.#applySettings(await this.settings.load());
      this.library.select(this.saved.selectedRouteId);
    } else if (key === 'routes') {
      await this.library.load();
      await this.#refreshPodiums();
    } else {
      this.#set({ historyVersion: this.state.historyVersion + 1 });
      if (this.recorder.state === 'idle') {
await this.#recoverActivity();
}
      await this.#refreshPodiums();
    }
  }

  async deleteActivity(id: string): Promise<void> {
    await this.history.delete(id);
    await this.#refreshPodiums();
  }

  async #refreshPodiums(): Promise<void> {
    const lengths = new Map<string, number | undefined>();
    const lengthOf = (id: string) => {
      if (!lengths.has(id)) {
        const record = this.library.find(id);
        let lengthM: number | undefined;
        try {
          lengthM = record && routeOf(record).lengthM;
        } catch {
          lengthM = undefined;
        }
        lengths.set(id, lengthM);
      }
      return lengths.get(id);
    };
    await this.history.fillRouteTimes(lengthOf);
    this.#set({ podiums: await this.history.podiums() });
  }

  subscribe = (listener: () => void) => this.changed.on(listener);
  getSnapshot = () => this.state;

  async run(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (e) {
      this.errors.emit((e as Error).message);
    }
  }

  /** Reconnects every known real device that is disconnected; one toast names the ones that failed. */
  async connectAll(): Promise<void> {
    const failed: string[] = [];
    await Promise.all(
      (Object.keys(this.slots) as SlotKey[])
        .filter((key) => reconnectable(this.state.devices[key]))
        .map((key) => this.slots[key].active.connection)
        .map((c) => c.reconnect().catch(() => failed.push(c.name ?? 'Device'))),
    );
    if (failed.length) {
      this.errors.emit(`Not connected: ${failed.join(', ')}`);
    }
  }

  async importRoute(name: string, gpx: string, withElevation: boolean): Promise<void> {
    const record = await this.library.import(name, gpx);
    if (withElevation && !routeOf(record).hasElevation) {
      await this.fetchRouteElevation(record.id);
    }
  }

  async fetchRouteElevation(id: string): Promise<void> {
    const record = this.library.find(id);
    if (!record || this.state.elevationLoading.includes(id)) {
      return;
    }
    this.#set({ elevationLoading: [...this.state.elevationLoading, id] });
    try {
      const elevationsM = await fetchElevations(new Route(parseGpx(record.gpx)), loadMapterhornTile);
      if (this.state.activityActive && this.state.selectedRouteId === id) {
        throw new Error('not saved, because the ride is in progress');
      }
      await this.library.setElevations(id, elevationsM);
    } catch (e) {
      this.errors.emit(`Elevation: ${(e as Error).message}`);
    } finally {
      this.#set({ elevationLoading: this.state.elevationLoading.filter((loading) => loading !== id) });
    }
  }

  setExploreElevation(exploreElevation: ExploreElevation): void {
    this.#save({ exploreElevation });
    this.#set({ exploreElevation });
  }

  selectExplore(start: ExploreStart): void {
    this.library.select(undefined);
    this.#exploreCourse = new ExploreCourse(this.#exploreTerrain, start);
    this.#set({ exploreStart: start });
  }

  clearExplore(): void {
    this.#exploreCourse = undefined;
    this.#set({ exploreStart: undefined });
  }

  #resumeExplore({ start, at }: ExploreRef): void {
    const riddenTrack = this.recorder
      .snapshot()
      .records.filter((r) => r.latDeg !== undefined && r.lonDeg !== undefined && r.distanceM <= at.pathM)
      .map((r) => ({ lat: r.latDeg!, lon: r.lonDeg!, distanceM: r.distanceM }));
    this.#exploreCourse = new ExploreCourse(this.#exploreTerrain, start, at);
    this.#set({ exploreStart: start, riddenTrack });
    if (this.state.activityActive) {
      void this.#startExplorer();
    }
  }

  setTurn(turn: Turn): void {
    this.state.explorer?.setTurn(turn);
  }

  turnAround(): void {
    this.state.explorer?.turnAround(this.recorder.distanceM);
  }

  #advanceExplorer(): void {
    if (this.recorder.state !== 'recording') {
      return;
    }
    const aheadM = ((this.state.bike.speedKmh ?? 0) / 3.6) * EXPLORE_AHEAD_S;
    this.state.explorer?.advance(this.recorder.distanceM + aheadM).catch(() => {});
  }

  async #startExplorer(): Promise<void> {
    const course = this.#exploreCourse;
    if (!course) {
      return;
    }
    try {
      const client = await TilesClient.create(this.state.googleApiKey);
      const { panoId, headingDeg, pathM } = course.from;
      const onChange = (explore: ExplorerState) => {
        if (this.state.explorer === explorer) {
          this.#set({ explore });
        }
      };
      const explorer = await LinkExplorer.create(client, panoId, headingDeg, onChange, pathM);
      if (this.#exploreCourse !== course || !this.state.activityActive) {
        return;
      }
      course.explorer = explorer;
      this.#set({ explorer, explore: explorer.state });
    } catch (e) {
      this.errors.emit(`Street View: ${(e as Error).message}`);
      this.clearExplore();
    }
  }

  setGrade(grade: number): void {
    this.#set({ grade: Math.min(GRADE_MAX, Math.max(GRADE_MIN, grade)) });
  }

  setSimPower(watts: number): void {
    this.simTrainer.powerW = watts;
    this.#set({ simPower: watts });
  }

  setShiftingModel(id: string): void {
    this.#save({ shiftingModelId: id });
    this.#set({ shiftingModelId: id });
  }

  get bike(): Bike | undefined {
    return this.state.bikes.find((b) => b.id === this.state.bikeId);
  }

  selectBike(id: string): void {
    this.#save({ bikeId: id });
    this.#set({ bikeId: id });
  }

  /** Adds or replaces by id. */
  saveBike(bike: Bike): void {
    const bikes = this.state.bikes.some((b) => b.id === bike.id)
      ? this.state.bikes.map((b) => (b.id === bike.id ? bike : b))
      : [...this.state.bikes, bike];
    this.#save({ bikes });
    this.#set({ bikes });
  }

  deleteBike(id: string): void {
    const bikes = this.state.bikes.filter((b) => b.id !== id);
    const bikeId = this.state.bikeId === id ? DEFAULT_BIKE_ID : this.state.bikeId;
    this.#save({ bikes, bikeId });
    this.#set({ bikes, bikeId });
  }

  setStartAltitude(m: number): void {
    const value = Number.isFinite(m) ? m : 0;
    this.recorder.startAltitudeM = value;
    this.#save({ startAltitudeM: value });
    this.#set({ startAltitudeM: value });
  }

  setRouteSmoothing(m: number): void {
    this.#save({ routeSmoothingM: validSmoothingM(m) });
    this.#set({ routeSmoothingM: validSmoothingM(m) });
  }

  /** Manual mode starts from the zones in use. False: the zones would not ascend. */
  setHrZoneSettings(patch: Partial<HrZoneSettings>): boolean {
    if (patch.hrZoneMode === 'manual' && this.state.hrZoneMode !== 'manual') {
patch = { ...patch, manualHrZones: this.state.hrZones };
}
    if (patch.manualHrZones && !validHrZones(patch.manualHrZones)) {
return false;
}
    const state = hrZoneState({ ...this.state, ...patch });
    if (!validHrZones(state.hrZones)) {
return false;
}
    this.#save(patch);
    this.recorder.hrZones = state.hrZones;
    this.#set(state);
    return true;
  }

  setRouteEnd(end: RouteEnd): void {
    this.#save({ routeEnd: end });
    this.#set({ routeEnd: end });
  }

  setTheme(theme: Theme): void {
    this.#save({ theme });
    this.#set({ theme });
  }

  setDateFormat(dateFormat: DateFormat): void {
    this.#save({ dateFormat });
    this.#set({ dateFormat });
  }

  setTimeFormat(timeFormat: TimeFormat): void {
    this.#save({ timeFormat });
    this.#set({ timeFormat });
  }

  setUnits(units: Units): void {
    this.#save({ units });
    this.#set({ units });
  }

  setGoogleApiKey(key: string): void {
    this.#save({ googleApiKey: key.trim() || undefined });
    this.#set({ googleApiKey: key.trim() });
  }

  setRideView(rideView: RideView): void {
    this.#save({ rideView });
    this.#set({ rideView });
  }

  setRideLayout(rideLayout: RideLayout): void {
    this.#save({ rideLayout });
    this.#set({ rideLayout });
  }

  setMapOrientation(mapOrientation: MapOrientation): void {
    this.#save({ mapOrientation });
    this.#set({ mapOrientation });
  }

  setAutoFullscreen(autoFullscreen: boolean): void {
    this.#save({ autoFullscreen });
    this.#set({ autoFullscreen });
  }

  setTileVisible(id: RideMetricId, visible: boolean): void {
    const hiddenTiles = [...this.state.hiddenTiles.filter((t) => t !== id), ...(visible ? [] : [id])];
    this.#save({ hiddenTiles });
    this.#set({ hiddenTiles });
  }

  async saveActivity(): Promise<void> {
    this.#set({ saving: true });
    await this.run(async () => {
      this.activity.stop();
      const saved = await this.activity.save(this.history);
      if (saved) {
        await this.#refreshPodiums();
        this.#set({ historyVersion: this.state.historyVersion + 1, savedActivity: (await this.history.get(saved.id)) ?? saved });
      }
    });
    this.#set({ saving: false });
  }

  clearSavedActivity(): void {
    this.#set({ savedActivity: undefined });
  }

  async #recoverActivity(): Promise<void> {
    if (await this.activity.recover()) {
      this.library.select(this.recorder.activityRoute?.id);
      const explore = this.recorder.activityExplore;
      if (explore) {
        this.#resumeExplore(explore);
      }
    }
  }

  setStopBehaviour(patch: Partial<Pick<AppState, 'autoPauseDelayS' | 'manualResume' | 'autoStopMin'>>): void {
    this.#save(patch);
    this.#applyStopSettings({ ...this.state, ...patch });
    this.#set(patch);
  }

  #applyStopSettings(s: Pick<AppState, 'autoPauseDelayS' | 'manualResume' | 'autoStopMin'>): void {
    this.recorder.autoPause =
      s.autoPauseDelayS === null ? { enabled: false, delayS: AUTO_PAUSE_DELAY_S } : { enabled: true, delayS: s.autoPauseDelayS };
    this.recorder.autoResume = !s.manualResume;
    this.recorder.autoStopMin = s.autoStopMin;
  }

  #applySettings(s: AppSettings): void {
    this.saved = s;
    this.recorder.startAltitudeM = s.startAltitudeM ?? 0;
    const state = settingsState(s);
    this.#applyStopSettings(state);
    this.recorder.hrZones = state.hrZones;
    this.#set(state);
  }

  #track(key: SlotKey): void {
    const slot = this.slots[key];
    const sync = () => {
      const c = slot.active.connection;
      const view = { status: c.state, name: c.name ?? '', known: !!c.id, sim: slot.active === slot.sim };
      this.#set({ devices: { ...this.state.devices, [key]: view } });
    };
    for (const device of [slot.real, slot.sim]) {
      device.connection.status.on((s) => {
        if (slot.active !== device) {
return;
}
        sync();
        if (s === 'connected' && device === slot.real) {
this.#save({ [SLOT_SETTING[key]]: device.connection.id });
}
        if (device === slot.sim && (s === 'connected' || s === 'disconnected')) {
this.simSession.set(key, s === 'connected');
}
      });
    }
    slot.changed.on(sync);
  }

  #onButton(slot: DeviceSlot<Controller>, c: Controller, e: ButtonEvent): void {
    if (slot.active !== c || !e.pressed) {
return;
}
    const patch: Partial<AppState> = { lastButton: e };
    if (e.button === 'up' && this.state.manualGrade) {
patch.grade = Math.min(GRADE_MAX, this.state.grade + 1);
}
    if (e.button === 'down' && this.state.manualGrade) {
patch.grade = Math.max(GRADE_MIN, this.state.grade - 1);
}
    if (e.button === 'left' || e.button === 'right') {
      this.setTurn(e.button);
    }
    this.#set(patch);
    const shift = SHIFTS[e.button];
    if (shift) {
this.shifter.shift(...shift);
}
  }

  #setBrakes(i: number, b: Brakes): void {
    this.#brakesBySlot[i] = b;
    this.#set({
      brakes: {
        left: strongest(this.#brakesBySlot.map((x) => x.left)),
        right: strongest(this.#brakesBySlot.map((x) => x.right)),
      },
    });
  }

  #sampleLive(): void {
    const { bike, heartRate, devices } = this.state;
    if (devices.trainer.status !== 'connected' && devices.hrm.status !== 'connected') {
return;
}
    const point: LivePoint = {
      t: Date.now() / 1000,
      power: devices.trainer.status === 'connected' ? bike.powerW : undefined,
      hr: devices.hrm.status === 'connected' ? heartRate : undefined,
    };
    const live = [...this.state.live, point].filter((p) => point.t - p.t <= LIVE_WINDOW_S);
    this.#set({ live });
  }

  #save(patch: Partial<AppSettings>): void {
    Object.assign(this.saved, patch);
    void this.settings.save(this.saved);
  }

  #set(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    this.#derive();
    this.changed.emit();
  }

  #derive(): void {
    const s = this.state;
    const record = s.routes.find((r) => r.id === s.selectedRouteId);
    const smoothingM = validSmoothingM(s.routeSmoothingM);
    const routeKey = record ? `${record.id}|${smoothingM}|${s.routeEnd}|${record.elevationsM?.length ?? 'gpx'}` : '';
    if (routeKey !== this.#routeKey) {
      this.#routeKey = routeKey;
      let route: Route | undefined;
      try {
        route = record && routeOf(record, smoothingM);
      } catch (e) {
        this.errors.emit((e as Error).message);
      }
      s.route = route;
      s.ride = route && new RouteRide(route, s.routeEnd);
      this.recorder.routeRef = record && { id: record.id, name: record.name };
    }
    this.recorder.course = s.ride ?? this.#exploreCourse;
    s.activityActive = s.activity.state === 'recording' || s.activity.state === 'paused';
    s.ridePosition = s.ride?.at(s.activityActive ? s.activity.distanceM : 0);
    s.trainerGrade = s.ridePosition?.gradePercent ?? s.exploreGrade ?? s.grade;
    s.manualGrade = s.ridePosition?.gradePercent === undefined && s.exploreGrade === undefined;
    if (s.trainerGrade !== this.#sentGrade) {
      this.#sentGrade = s.trainerGrade;
      this.trainers.real.setGrade(s.trainerGrade);
      this.trainers.sim.setGrade(s.trainerGrade);
    }
    const bike = s.bikes.find((b) => b.id === s.bikeId);
    if (bike !== this.#bikeUsed || !this.#shiftingModel) {
      const used = this.#bikeUsed;
      if (!this.#shiftingModel || bike?.id !== used?.id || (bike && used && gearingChanged(bike, used))) {
this.#replaceShifter(bike);
}
      this.#bikeUsed = bike;
      this.recorder.bikeRef = { id: bike?.id ?? DEFAULT_BIKE_ID, name: bike?.name ?? DEFAULT_BIKE_NAME };
      this.#shiftingModelKey = undefined;
    }
    const model = SHIFTING_MODELS.find((m) => m.id === s.shiftingModelId) ?? SHIFTING_MODELS[0];
    const setup = shiftingSetup(bike);
    const modelKey = `${model.id}|${setup.realRatio}|${setup.wheelCircumferenceMm}`;
    if (!this.#shiftingModel || this.#shiftingModelKey !== modelKey) {
      this.#shiftingModelKey = modelKey;
      this.#shiftingModel = model.create(
        {
          wheelCircumference: {
            setWheelCircumference: (mm) => {
              this.trainers.real.setWheelCircumference(mm);
              this.trainers.sim.setWheelCircumference(mm);
            },
          },
        },
        setup,
      );
      this.#sentRatio = undefined;
    }
    if (s.ratio !== this.#sentRatio) {
      this.#sentRatio = s.ratio;
      this.#shiftingModel.setRatio(s.ratio);
    }
    const wake = s.devices.trainer.status === 'connected';
    if (wake !== this.#wake) {
      this.#wake = wake;
      void this.wakeLock.set(wake);
    }
  }

  #replaceShifter(bike: Bike | undefined): void {
    this.#unsubscribeShifter();
    this.shifter = createShifter(bike);
    this.#unsubscribeShifter = this.shifter.changed.on((ratio) => this.#set({ gear: this.shifter.view, ratio }));
    this.state.gear = this.shifter.view;
    this.state.ratio = this.shifter.ratio;
  }

  #unsubscribeShifter: () => void;
  #bikeUsed?: Bike;
  #shiftingModelKey?: string;
  #sentRatio?: number;
  #wake = false;
}

export const store = new AppStore();
