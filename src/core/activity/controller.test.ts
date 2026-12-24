// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { ActivityController } from './controller';
import { ActivityPersistence } from './persistence';
import { Recorder } from './recorder';

function controller() {
  const store = { load: async () => undefined, save: async () => {}, clear: async () => {} };
  return new ActivityController(new Recorder(), new ActivityPersistence(store), () => ({ gradePercent: 0 }));
}

describe('ActivityController.toggle', () => {
  it('starts, pauses and resumes', () => {
    const c = controller();
    c.toggle();
    expect(c.recorder.state).toBe('recording');
    c.toggle();
    expect(c.recorder.state).toBe('paused');
    c.toggle();
    expect(c.recorder.state).toBe('recording');
    c.stop();
  });

  it('does nothing when stopped', () => {
    const c = controller();
    c.start();
    c.stop();
    c.toggle();
    expect(c.recorder.state).toBe('stopped');
  });
});
