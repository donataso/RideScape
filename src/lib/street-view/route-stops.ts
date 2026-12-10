// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { bearingDeg, haversineM, isRoadPano, type LatLon, type PanoStop, type StopSource } from './stops';
import type { TilesClient } from './tiles-client';

const SAMPLE_STEP_M = 5;
const SAMPLES_PER_REQUEST = 40;
const REVISIT_M = 15;
const LOOKAHEAD_M = 400;
const HEADING_SPAN_M = 10;
const MIN_HEADING_SPAN_M = 0.1;

export interface StreetViewPath {
  lengthM: number;
  positionAt(pathM: number): LatLon;
}

interface Sampled {
  panoId: string;
  pathM: number;
}

interface Run {
  panoId: string;
  fromM: number;
  toM: number;
}

/** Panoramas nearest to a known path, at the middle of the path stretch each one covers. */
export class RouteStops implements StopSource {
  readonly #sampled: Sampled[] = [];
  readonly #lastSeenM = new Map<string, number>();
  #cursorM: number;
  #run?: Run;
  #done = false;

  constructor(
    private readonly client: Pick<TilesClient, 'fetchMetadata' | 'findPanoIds'>,
    private readonly path: StreetViewPath,
    startM: number,
  ) {
    this.#cursorM = Math.max(0, startM);
  }

  async next(afterM: number, minM: number, riderM: number): Promise<PanoStop | undefined> {
    for (;;) {
      const found = await this.#find(afterM, minM, riderM);
      if (!found) {
        return undefined;
      }
      const meta = await this.client.fetchMetadata(found.panoId);
      const index = this.#sampled.indexOf(found);
      if (isRoadPano(meta)) {
        this.#sampled.splice(0, index);
        return { ...found, ...this.#headingsAt(found.pathM), meta };
      }
      this.#sampled.splice(index, 1);
    }
  }

  async #find(afterM: number, minM: number, riderM: number): Promise<Sampled | undefined> {
    const pick = () => this.#sampled.find((s) => s.pathM > afterM && s.pathM >= minM);
    let found = pick();
    while (!found && !this.#done && this.#cursorM < riderM + LOOKAHEAD_M) {
      await this.#fetchMore();
      found = pick();
    }
    const last = this.#sampled.at(-1);
    return found ?? (this.#done && last && last.pathM > afterM ? last : undefined);
  }

  #pointAt(pathM: number): LatLon {
    return this.path.positionAt(Math.min(this.path.lengthM, Math.max(0, pathM)));
  }

  #headingsAt(pathM: number) {
    const here = this.#pointAt(pathM);
    const before = this.#pointAt(pathM - HEADING_SPAN_M);
    const after = this.#pointAt(pathM + HEADING_SPAN_M);
    const outHeading = haversineM(here, after) > MIN_HEADING_SPAN_M ? bearingDeg(here, after) : bearingDeg(before, here);
    const inHeading = haversineM(before, here) > MIN_HEADING_SPAN_M ? bearingDeg(before, here) : outHeading;
    return { inHeading, outHeading };
  }

  async #fetchMore(): Promise<void> {
    const samplesM: number[] = [];
    for (let m = this.#cursorM; samplesM.length < SAMPLES_PER_REQUEST && m <= this.path.lengthM; m += SAMPLE_STEP_M) {
      samplesM.push(m);
    }
    const ids = await this.client.findPanoIds(
      samplesM.map((m) => {
        const { lat, lon } = this.path.positionAt(m);
        return { lat, lng: lon };
      }),
    );
    samplesM.forEach((m, index) => this.#add(ids[index] ?? '', m));
    this.#cursorM = samplesM.at(-1)! + SAMPLE_STEP_M;
    if (this.#cursorM > this.path.lengthM) {
      this.#flush();
      this.#done = true;
    }
  }

  #add(panoId: string, pathM: number) {
    if (panoId && this.#run?.panoId === panoId) {
      this.#run.toM = pathM;
      return;
    }
    this.#flush();
    if (panoId) {
      this.#run = { panoId, fromM: pathM, toM: pathM };
    }
  }

  #flush() {
    const run = this.#run;
    if (!run) {
      return;
    }
    this.#run = undefined;
    const pathM = (run.fromM + run.toM) / 2;
    const lastSeenM = this.#lastSeenM.get(run.panoId);
    this.#lastSeenM.set(run.panoId, pathM);
    if (lastSeenM === undefined || pathM - lastSeenM > REVISIT_M) {
      this.#sampled.push({ panoId: run.panoId, pathM });
    }
  }
}
