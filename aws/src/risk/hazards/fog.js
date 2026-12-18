import { CHECKED, SOURCES, fogCheck, trainNumber } from '../../../../web/fog.js';
import { climateSide, fogShareRead, gap, joinHazard, finding } from '../judge.js';
import { legDay } from '../place.js';

const listSource = () => ({ name: 'Indian Railways fog cancellation list', url: SOURCES.BT, checked: CHECKED });

function listSide(leg) {
  if (leg?.mode !== 'train') return null;
  const number = trainNumber(leg.number);
  if (!number) return gap('fog', 'No train number, so the fog list was not checked.', listSource());
  if (!legDay(leg)) return gap('fog', 'No departure date, so the fog list was not checked.', listSource());
  const hit = fogCheck({ mode: 'train', number, dep: leg.dep });
  if (!hit) return gap('fog', `Train ${number} is not on the fog list checked ${CHECKED}. That does not mean it is running.`, listSource());
  const source = { name: 'Indian Railways fog cancellation list', url: hit.source, checked: CHECKED };
  if (hit.status === 'possible') {
    return finding({ hazard: 'fog', level: 'medium', reason: `Train ${hit.number} may be on the fog cancellation list. It depends on the day it left its first station. Checked ${CHECKED}.`, source });
  }
  if (hit.status === 'shortened') {
    return finding({ hazard: 'fog', level: 'high', reason: `Train ${hit.number} is cut short on the fog cancellation list (${hit.cut}). Checked ${CHECKED}.`, source });
  }
  return finding({ hazard: 'fog', level: 'high', reason: `Train ${hit.number} is on the fog cancellation list for this date. Checked ${CHECKED}.`, source });
}

export const fog = {
  id: 'fog',
  label: 'Fog',
  check(leg, ctx) {
    return joinHazard('fog', [listSide(leg), climateSide(leg, ctx, 'fog', fogShareRead)]);
  }
};
