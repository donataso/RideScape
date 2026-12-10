// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

const TILES_URL = 'https://tile.googleapis.com/v1';
const PANORAMA_SESSION: SessionKind = {
  storage: 'streetViewTilesSession',
  request: { mapType: 'streetview', language: 'en-US', region: 'US' },
};
const COVERAGE_SESSION: SessionKind = {
  storage: 'streetViewCoverageSession',
  request: { mapType: 'roadmap', language: 'en-US', region: 'US', layerTypes: ['layerStreetview'], overlay: true },
};
const SESSION_RENEW_MS = 60_000;
const RETRIES = 3;
const RETRY_DELAY_MS = 500;
const PANO_SEARCH_RADIUS_M = 50;

export interface Link {
  panoId: string;
  heading: number;
}

export interface Metadata {
  panoId: string;
  lat: number;
  lng: number;
  imageWidth: number;
  imageHeight: number;
  tileWidth: number;
  tileHeight: number;
  heading: number;
  imageryType?: 'indoor' | 'outdoor';
  copyright?: string;
  links?: Link[];
}

interface SessionKind {
  storage: string;
  request: Record<string, unknown>;
}

interface StoredSession {
  key: string;
  session: string;
  expiry: string;
}

function readStoredSession(storage: string, key: string): string | undefined {
  try {
    const stored = JSON.parse(localStorage.getItem(storage) ?? 'null') as StoredSession | null;
    const valid = stored?.key === key && Number(stored.expiry) * 1000 > Date.now() + SESSION_RENEW_MS;
    return valid ? stored.session : undefined;
  } catch {
    return undefined;
  }
}

function storeSession(storage: string, session: StoredSession) {
  try {
    localStorage.setItem(storage, JSON.stringify(session));
  } catch {
    return;
  }
}

export class TilesClient {
  private constructor(
    private readonly key: string,
    private readonly session: string,
  ) {}

  static async create(key: string): Promise<TilesClient> {
    return new TilesClient(key, await TilesClient.openSession(key, PANORAMA_SESSION));
  }

  /** Tile URL template of the transparent layer that marks roads and photos with Street View. */
  static async coverageTilesUrl(key: string): Promise<string> {
    const session = await TilesClient.openSession(key, COVERAGE_SESSION);
    return `${TILES_URL}/2dtiles/{z}/{x}/{y}?${new URLSearchParams({ session, key })}`;
  }

  private static async openSession(key: string, { storage, request }: SessionKind): Promise<string> {
    const stored = readStoredSession(storage, key);
    if (stored) {
      return stored;
    }
    const response = await TilesClient.request(`${TILES_URL}/createSession?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    const body = await TilesClient.json<{ session: string; expiry: string }>(response);
    storeSession(storage, { key, session: body.session, expiry: body.expiry });
    return body.session;
  }

  private static async request(url: string, init?: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url, init);
      const retryable = response.status >= 500 || response.status === 429;
      if (!retryable || attempt >= RETRIES) {
        return response;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * 2 ** attempt));
    }
  }

  private static async json<T>(response: Response): Promise<T> {
    if (!response.ok) {
      throw new Error(`${response.status} ${await response.text()}`);
    }
    return (await response.json()) as T;
  }

  private url(path: string, params: Record<string, string> = {}): string {
    return `${TILES_URL}/${path}?${new URLSearchParams({ session: this.session, key: this.key, ...params })}`;
  }

  async findPanoIds(locations: { lat: number; lng: number }[]): Promise<string[]> {
    const response = await TilesClient.request(this.url('streetview/panoIds'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locations, radius: PANO_SEARCH_RADIUS_M }),
    });
    return (await TilesClient.json<{ panoIds: string[] }>(response)).panoIds;
  }

  async fetchMetadata(panoId: string): Promise<Metadata> {
    return TilesClient.json<Metadata>(await TilesClient.request(this.url('streetview/metadata', { panoId })));
  }

  async fetchTile(panoId: string, zoom: number, x: number, y: number): Promise<ImageBitmap | undefined> {
    const response = await TilesClient.request(this.url(`streetview/tiles/${zoom}/${x}/${y}`, { panoId }));
    return response.ok ? createImageBitmap(await response.blob()) : undefined;
  }
}
