import { airlineSide } from '../judge.js';

export const airline = {
  id: 'airline',
  label: 'Airline cancellations and delays',
  check(leg, ctx) {
    return airlineSide(leg, ctx);
  }
};
