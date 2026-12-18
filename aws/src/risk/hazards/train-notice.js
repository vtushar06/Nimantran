import { noticeSide } from '../judge.js';

export const trainNotice = {
  id: 'train-notice',
  label: 'Train cancellations and diversions',
  check(leg, ctx) {
    return noticeSide(leg, ctx);
  }
};
