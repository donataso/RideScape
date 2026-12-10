// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { bearingDeg, haversineM, isRoadPano, signedAngle, wrap, type LatLon, type PanoStop, type StopSource, type UTurn } from './stops';
import type { Link, Metadata, TilesClient } from './tiles-client';

const MAX_FORWARD_DEG = 100;
const MIN_TURN_DEG = 25;
const MAX_LINKS_PER_HOP = 3;
const JUNCTION_LOOKAHEAD_M = 150;
const MAX_CACHED = 200;
const MAX_LINKS_PER_ADVANCE = 20;
const START_SEARCH_RADII_M = [25, 50];
const START_SEARCH_BEARINGS = [0, 45, 90, 135, 180, 225, 270, 315];
const M_PER_DEG = 111_195;

export type Turn = 'left' | 'right';

export interface Junction {
  panoId: string;
  pathM: number;
  options: Turn[];
}

export interface ExplorerState {
  junction?: Junction;
  turn?: Turn;
}

interface Node {
  meta: Metadata;
  pathM: number;
  inHeading: number;
  stop?: boolean;
  /** Set where the rider turned around: `meta` is then the panorama behind, at `panoM`. */
  turn?: { position: LatLon; panoM: number };
}

interface Choices {
  straight?: Link;
  left?: Link;
  right?: Link;
}

const positionOf = (meta: Metadata): LatLon => ({ lat: meta.lat, lon: meta.lng });
const nodePosition = (node: Node): LatLon => node.turn?.position ?? positionOf(node.meta);
const reverse = (heading: number) => wrap(heading + 180, 360);

function lastIndexOf<T>(items: T[], match: (item: T) => boolean): number {
  for (let index = items.length - 1; index > 0; index--) {
    if (match(items[index])) {
      return index;
    }
  }
  return 0;
}

export function choicesOf(meta: Metadata, inHeading: number): Choices {
  const forward = (meta.links ?? [])
    .map((link) => ({ link, angle: signedAngle(inHeading, link.heading) }))
    .filter(({ angle }) => Math.abs(angle) <= MAX_FORWARD_DEG);
  if (forward.length === 0) {
    return {};
  }
  const straight = forward.reduce((best, item) => (Math.abs(item.angle) < Math.abs(best.angle) ? item : best));
  const lefts = forward.filter(({ angle }) => angle < straight.angle - MIN_TURN_DEG);
  const rights = forward.filter(({ angle }) => angle > straight.angle + MIN_TURN_DEG);
  return {
    straight: straight.link,
    left: lefts.reduce<(typeof forward)[number] | undefined>((best, item) => (!best || item.angle > best.angle ? item : best), undefined)?.link,
    right: rights.reduce<(typeof forward)[number] | undefined>((best, item) => (!best || item.angle < best.angle ? item : best), undefined)?.link,
  };
}

function pointsAround({ lat, lon }: LatLon): LatLon[] {
  return START_SEARCH_RADII_M.flatMap((radiusM) =>
    START_SEARCH_BEARINGS.map((bearing) => {
      const angle = (bearing * Math.PI) / 180;
      return {
        lat: lat + (radiusM * Math.cos(angle)) / M_PER_DEG,
        lon: lon + (radiusM * Math.sin(angle)) / (M_PER_DEG * Math.cos((lat * Math.PI) / 180)),
      };
    }),
  );
}

function dropLink(meta: Metadata, panoId: string) {
  meta.links = meta.links?.filter((link) => link.panoId !== panoId);
}

/** Nearest road panorama to a point, with the road headings a ride can start in. */
export async function findStartPano(client: Pick<TilesClient, 'fetchMetadata' | 'findPanoIds'>, point: LatLon): Promise<Metadata> {
  const findIds = (points: LatLon[]) => client.findPanoIds(points.map(({ lat, lon }) => ({ lat, lng: lon })));
  const [nearestId] = await findIds([point]);
  const nearest = nearestId ? await client.fetchMetadata(nearestId) : undefined;
  if (nearest && isRoadPano(nearest)) {
    return nearest;
  }
  const ids = new Set((await findIds(pointsAround(point))).filter((id) => id && id !== nearestId));
  const roads = (await Promise.all([...ids].map((id) => client.fetchMetadata(id)))).filter(isRoadPano);
  if (roads.length === 0) {
    throw new Error('No road with Street View here');
  }
  const distanceM = (meta: Metadata) => haversineM(point, positionOf(meta));
  return roads.reduce((best, meta) => (distanceM(meta) < distanceM(best) ? meta : best));
}

const optionsOf = (choices: Choices): Turn[] => (['left', 'right'] as const).filter((turn) => !!choices[turn]);

/** Follows Street View links from a start point; the rider picks the road at each junction. */
export class LinkExplorer implements StopSource {
  readonly #nodes: Node[];
  readonly #cache = new Map<string, Promise<Metadata>>();
  #state: ExplorerState = {};
  #previewToken = 0;
  #epoch = 0;
  #uTurn?: UTurn;
  /** Road straight ahead of the explored one, up to the next junction. */
  #preview: Node[] = [];
  #extension?: Promise<boolean>;

  private constructor(
    private readonly client: Pick<TilesClient, 'fetchMetadata'>,
    start: Node,
    private readonly onChange?: (state: ExplorerState) => void,
  ) {
    this.#nodes = [start];
    void this.#refreshJunction();
  }

  static async create(
    client: Pick<TilesClient, 'fetchMetadata'>,
    panoId: string,
    headingDeg: number,
    onChange?: (state: ExplorerState) => void,
    pathM = 0,
  ): Promise<LinkExplorer> {
    const meta = await client.fetchMetadata(panoId);
    return new LinkExplorer(client, { meta, pathM, inHeading: headingDeg }, onChange);
  }

  get state(): ExplorerState {
    return this.#state;
  }

  get lengthM(): number {
    return this.#tail.pathM;
  }

  get track(): LatLon[] {
    return this.#nodes.map(nodePosition);
  }

  /** End of the explored and previewed road. */
  get previewM(): number {
    return Math.max(this.#tail.pathM, this.#preview.at(-1)?.pathM ?? 0);
  }

  positionAt(pathM: number): LatLon {
    return this.#positionOn(this.#nodes, pathM);
  }

  /** Like `positionAt`, but continues along the previewed road. */
  previewPositionAt(pathM: number): LatLon {
    const tail = this.#tail;
    return pathM <= tail.pathM
      ? this.positionAt(pathM)
      : this.#positionOn([tail, ...this.#preview.filter((node) => node.pathM > tail.pathM)], pathM);
  }

  #positionOn(nodes: Node[], pathM: number): LatLon {
    const { from, to, t } = this.#locate(pathM, nodes);
    const a = nodePosition(from);
    if (!to) {
      return a;
    }
    const b = nodePosition(to);
    return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
  }

  headingAt(pathM: number): number {
    const { from, to } = this.#locate(pathM);
    return to ? to.inHeading : from.inHeading;
  }

  /** The panorama behind the rider; an exploration created from it continues the same road. */
  roadPointAt(pathM: number): LatLon & { panoId: string; headingDeg: number; pathM: number } {
    const { from, to } = this.#locate(pathM);
    return {
      ...positionOf(from.meta),
      panoId: from.meta.panoId,
      headingDeg: (to ?? from).inHeading,
      pathM: from.turn?.panoM ?? from.pathM,
    };
  }

  setTurn(turn: Turn) {
    if (!this.#state.junction?.options.includes(turn)) {
      return;
    }
    this.#update({ turn: this.#state.turn === turn ? undefined : turn });
  }

  get uTurn(): UTurn | undefined {
    return this.#uTurn;
  }

  /** Rides back the way it came from `riderM`, mirroring the path back to the last emitted stop. */
  turnAround(riderM: number) {
    const nodes = this.#nodes;
    this.#epoch++;
    const behind = lastIndexOf(nodes, (node) => node.pathM <= riderM);
    const reachedM = Math.min(riderM, this.#tail.pathM);
    const position = this.positionAt(riderM);
    const ahead = nodes[behind + 1] && (nodes.slice(behind + 1).find((node) => node.stop) ?? this.#tail);
    const back = this.#hopBehind(behind).map((index) => ({ node: nodes[index], after: nodes[index + 1] }));
    nodes.length = behind + 1;
    if (ahead && riderM > nodes[behind].pathM) {
      nodes.push({ meta: ahead.meta, pathM: riderM, inHeading: ahead.inHeading, turn: { position, panoM: 2 * riderM - ahead.pathM } });
    }
    for (const { node, after } of back) {
      nodes.push({
        meta: node.meta,
        pathM: riderM + reachedM - (node.turn?.panoM ?? node.pathM),
        inHeading: node.turn ? node.inHeading : reverse((after ?? node).inHeading),
      });
    }
    this.#tail.stop = true;
    this.#preview = [];
    this.#uTurn = { id: (this.#uTurn?.id ?? 0) + 1, atM: riderM, panoId: this.#tail.meta.panoId, backM: this.#tail.pathM };
    this.#update({ junction: undefined, turn: undefined });
    void this.#refreshJunction();
  }

  /** Follows the road until it reaches `toM`. */
  async advance(toM: number): Promise<void> {
    let added = false;
    for (let count = 0; count < MAX_LINKS_PER_ADVANCE && this.#tail.pathM < toM && (await this.#extend()); count++) {
      added = true;
    }
    if (added) {
      void this.#refreshJunction();
    }
  }

  async next(afterM: number, minM: number, riderM: number): Promise<PanoStop | undefined> {
    if (afterM === -Infinity) {
      return this.#firstStop(riderM);
    }
    const known = this.#knownStop(Math.max(afterM, riderM), minM);
    if (known) {
      return known;
    }
    let added = false;
    for (let count = 0; count < MAX_LINKS_PER_HOP && (await this.#extend()); count++) {
      added = true;
      if (this.#tail.pathM >= minM) {
        break;
      }
    }
    if (!added) {
      return undefined;
    }
    void this.#refreshJunction();
    this.#tail.stop = true;
    return this.#stopOf(this.#nodes.length - 1);
  }

  #firstStop(riderM: number): PanoStop {
    const { from } = this.#locate(riderM);
    from.stop = true;
    const { panoId, pathM, headingDeg } = this.roadPointAt(riderM);
    return { panoId, pathM, inHeading: headingDeg, outHeading: headingDeg, meta: from.meta };
  }

  /** A stop on the road that is already explored. */
  #knownStop(afterM: number, minM: number): PanoStop | undefined {
    const first = this.#nodes.findIndex((node) => node.pathM > afterM);
    if (first < 0) {
      return undefined;
    }
    const hop = this.#nodes.slice(first, first + MAX_LINKS_PER_HOP);
    const reached = hop.findIndex((node) => node.pathM >= minM);
    const chosen = reached < 0 ? hop.length - 1 : reached;
    hop.forEach((node, offset) => {
      if (offset <= chosen) {
        node.stop = offset === chosen;
      }
    });
    return this.#stopOf(first + chosen);
  }

  /** Indexes from `behind` back to the last stop or turning point; only `behind` when no stop is within a hop. */
  #hopBehind(behind: number): number[] {
    const indexes: number[] = [];
    for (let index = behind; index >= Math.max(0, behind - MAX_LINKS_PER_HOP); index--) {
      indexes.push(index);
      if (this.#nodes[index].stop || this.#nodes[index].turn) {
        return indexes;
      }
    }
    return [behind];
  }

  /** Adds one panorama. Concurrent callers share it. */
  #extend(): Promise<boolean> {
    this.#extension ??= this.#append().finally(() => {
      this.#extension = undefined;
    });
    return this.#extension;
  }

  async #append(): Promise<boolean> {
    const epoch = this.#epoch;
    const from = this.#tail;
    const link = this.#chooseAndConsume(from);
    if (!link) {
      return false;
    }
    const meta = await this.#metadata(link.panoId);
    if (epoch !== this.#epoch) {
      return false;
    }
    if (!isRoadPano(meta)) {
      dropLink(from.meta, link.panoId);
      return this.#append();
    }
    this.#cache.delete(link.panoId);
    this.#preview = this.#preview[0]?.meta.panoId === link.panoId ? this.#preview.slice(1) : [];
    this.#nodes.push({
      meta,
      pathM: from.pathM + haversineM(positionOf(from.meta), positionOf(meta)),
      inHeading: bearingDeg(positionOf(from.meta), positionOf(meta)),
    });
    return true;
  }

  get #tail(): Node {
    return this.#nodes[this.#nodes.length - 1];
  }

  #locate(pathM: number, nodes = this.#nodes): { from: Node; to?: Node; t: number } {
    let index = nodes.length;
    while (index > 0 && nodes[index - 1].pathM > pathM) {
      index--;
    }
    if (index === 0 || index === nodes.length) {
      return { from: nodes[Math.max(0, index - 1)], t: 0 };
    }
    const from = nodes[index - 1];
    const to = nodes[index];
    return { from, to, t: (pathM - from.pathM) / Math.max(1e-6, to.pathM - from.pathM) };
  }

  #stopOf(index: number): PanoStop {
    const node = this.#nodes[index];
    const choices = choicesOf(node.meta, node.inHeading);
    const out = (this.#state.turn && choices[this.#state.turn]) || choices.straight;
    const outHeading = this.#nodes[index + 1]?.inHeading ?? out?.heading ?? node.inHeading;
    return { panoId: node.meta.panoId, pathM: node.pathM, inHeading: node.inHeading, outHeading, meta: node.meta };
  }

  #chooseAndConsume(node: Node): Link | undefined {
    const choices = choicesOf(node.meta, node.inHeading);
    const turn = this.#state.turn;
    if (!choices.straight) {
      return choicesOf(node.meta, reverse(node.inHeading)).straight;
    }
    if (optionsOf(choices).length === 0) {
      return choices.straight;
    }
    if (turn) {
      this.#update({ turn: undefined });
    }
    return (turn && choices[turn]) || choices.straight;
  }

  #metadata(panoId: string): Promise<Metadata> {
    let meta = this.#cache.get(panoId);
    if (!meta) {
      if (this.#cache.size >= MAX_CACHED) {
        this.#cache.delete(this.#cache.keys().next().value!);
      }
      meta = this.client.fetchMetadata(panoId);
      meta.catch(() => this.#cache.delete(panoId));
      this.#cache.set(panoId, meta);
    }
    return meta;
  }

  async #refreshJunction() {
    const token = ++this.#previewToken;
    let node = this.#tail;
    const preview: Node[] = [];
    let junction: Junction | undefined;
    try {
      while (node.pathM - this.#tail.pathM <= JUNCTION_LOOKAHEAD_M) {
        const choices = choicesOf(node.meta, node.inHeading);
        const options = optionsOf(choices);
        if (options.length > 0) {
          junction = { panoId: node.meta.panoId, pathM: node.pathM, options };
          break;
        }
        if (!choices.straight) {
          break;
        }
        const meta = await this.#metadata(choices.straight.panoId);
        if (token !== this.#previewToken) {
          return;
        }
        if (!isRoadPano(meta)) {
          dropLink(node.meta, meta.panoId);
          continue;
        }
        node = {
          meta,
          pathM: node.pathM + haversineM(positionOf(node.meta), positionOf(meta)),
          inHeading: bearingDeg(positionOf(node.meta), positionOf(meta)),
        };
        preview.push(node);
      }
    } catch {
      return;
    }
    if (token !== this.#previewToken) {
      return;
    }
    this.#preview = preview;
    const { turn: selected, junction: previous } = this.#state;
    const turn = selected && junction?.panoId === previous?.panoId && junction?.options.includes(selected) ? selected : undefined;
    this.#update({ junction, turn });
  }

  #update(change: Partial<ExplorerState>) {
    this.#state = { ...this.#state, ...change };
    this.onChange?.(this.#state);
  }
}
