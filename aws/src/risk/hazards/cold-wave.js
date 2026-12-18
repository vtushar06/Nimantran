import { alertSide, coldSide, joinHazard } from '../judge.js';

export const coldWave = {
  id: 'cold-wave',
  label: 'Cold wave',
  check(leg, ctx) {
    return joinHazard('cold-wave', [alertSide(leg, ctx, 'cold-wave', ['cold-wave']), coldSide(leg, ctx)]);
  }
};
