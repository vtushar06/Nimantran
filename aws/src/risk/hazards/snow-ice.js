import { alertSide, climateSide, joinHazard, snowRead } from '../judge.js';

export const snowIce = {
  id: 'snow-ice',
  label: 'Snow and ice',
  check(leg, ctx) {
    return joinHazard('snow-ice', [alertSide(leg, ctx, 'snow-ice', ['snow-ice']), climateSide(leg, ctx, 'snow-ice', snowRead)]);
  }
};
