// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

export const STRAVA_UPLOAD_URL = 'https://www.strava.com/upload/select';
export const GARMIN_UPLOAD_URL = 'https://connect.garmin.com/modern/import-data';
const FIT_MIME = 'application/vnd.ant.fit';

export function fitFile(bytes: Uint8Array<ArrayBuffer>, name: string): File {
  return new File([bytes], name, { type: FIT_MIME });
}

export function download(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
