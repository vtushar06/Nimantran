import { waitlistSide } from '../judge.js';

export const waitlist = {
  id: 'waitlist',
  label: 'Waitlist',
  check(leg, ctx) {
    return waitlistSide(leg, ctx);
  }
};
