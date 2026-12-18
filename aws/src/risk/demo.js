export const DEMO_NOW = '2026-12-18T04:30:00.000Z';

const patna = { name: 'Patna' };
const delhi = { name: 'Delhi' };

const cyclone = {
  id: 'demo-cyclone',
  kind: 'cyclone',
  level: 'high',
  title: 'Cyclone near the coast',
  from: '2026-12-18',
  to: '2026-12-22',
  regions: ['Bhubaneswar'],
  simulated: true,
  source: { name: 'Simulated cyclone alert', url: 'https://www.gdacs.org/', checked: '2026-12-18' }
};

export const DEMO_ROUTES = [
  { id: 'bus', label: 'Confirmed bus', mode: 'bus', number: '', dep: '2026-12-20T21:00', arr: '2026-12-21T18:00', from: patna, to: delhi, booking: { status: 'confirmed' } },
  { id: 'alliance', label: 'Alliance Air hop', mode: 'flight', number: '9I9001', carrier: '9I', dep: '2026-12-20T09:00', arr: '2026-12-20T11:00', from: patna, to: delhi, booking: { status: 'confirmed' } },
  { id: 'delhi-jan', label: 'January road, Delhi to Jaipur', mode: 'road', number: '', dep: '2027-01-12T08:00', arr: '2027-01-12T14:00', from: delhi, to: { name: 'Jaipur' }, booking: { status: 'confirmed' } },
  { id: 'cyclone', label: 'Coast flight under a simulated cyclone', mode: 'flight', number: 'QP9001', carrier: 'QP', dep: '2026-12-20T10:00', arr: '2026-12-20T13:00', from: { name: 'Bhubaneswar' }, to: delhi, booking: { status: 'confirmed' }, alerts: [cyclone] },
  { id: 'july', label: 'July road, Mumbai', mode: 'road', number: '', dep: '2026-07-15T08:00', arr: '2026-07-15T12:00', from: { name: 'Mumbai' }, to: { name: 'Pune' }, booking: { status: 'confirmed' } },
  { id: 'spice', label: 'SpiceJet hop', mode: 'flight', number: 'SG9001', carrier: 'SG', dep: '2026-12-20T14:00', arr: '2026-12-20T16:10', from: patna, to: delhi, booking: { status: 'confirmed' } },
  { id: 'srinagar', label: 'January road, Srinagar', mode: 'road', number: '', dep: '2027-01-10T09:00', arr: '2027-01-10T15:00', from: { name: 'Srinagar' }, to: { name: 'Jammu' }, booking: { status: 'confirmed' } },
  { id: 'fog', label: 'Waitlisted fog train', mode: 'train', number: '14003', dep: '2026-12-20T22:40', arr: '2026-12-21T18:00', from: { name: 'Malda' }, to: delhi, booking: { status: 'waitlist', position: 18, simulated: true } }
];

export const DEMO_CTX = { now: DEMO_NOW, alerts: [], news: [] };

export const DEMO_NOTE = 'These routes are fictional. The waitlist and the cyclone on the coast flight are simulated. Rain, snow, cold and airline figures are cited.';
