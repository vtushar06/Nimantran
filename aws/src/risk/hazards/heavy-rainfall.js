import { alertSide, climateSide, joinHazard, rainRead } from '../judge.js';

export const heavyRainfall = {
  id: 'heavy-rainfall',
  label: 'Heavy rainfall and flooding',
  check(leg, ctx) {
    return joinHazard('heavy-rainfall', [alertSide(leg, ctx, 'heavy-rainfall', ['heavy-rainfall', 'flood']), climateSide(leg, ctx, 'heavy-rainfall', rainRead)]);
  }
};
