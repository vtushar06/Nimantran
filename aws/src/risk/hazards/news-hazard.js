import { newsSide } from '../judge.js';

export function newsHazard(id, label, type) {
  return { id, label, check(leg, ctx) { return newsSide(leg, ctx, id, type, label); } };
}
