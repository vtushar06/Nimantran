import { alertSide } from '../judge.js';

export const cyclone = {
  id: 'cyclone',
  label: 'Cyclone',
  check(leg, ctx) {
    return alertSide(leg, ctx, 'cyclone', ['cyclone']);
  }
};
