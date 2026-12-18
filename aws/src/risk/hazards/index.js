import { airline } from './airline.js';
import { coldWave } from './cold-wave.js';
import { cyclone } from './cyclone.js';
import { fog } from './fog.js';
import { heavyRainfall } from './heavy-rainfall.js';
import { landslide } from './landslide.js';
import { roadClosure } from './road-closure.js';
import { snowIce } from './snow-ice.js';
import { strike } from './strike.js';
import { trainNotice } from './train-notice.js';
import { waitlist } from './waitlist.js';

export const HAZARDS = [fog, heavyRainfall, cyclone, snowIce, coldWave, airline, trainNotice, waitlist, roadClosure, strike, landslide];
