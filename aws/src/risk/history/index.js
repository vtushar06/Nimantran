import climate from './climate.json' with { type: 'json' };
import noaa from './noaa.json' with { type: 'json' };
import dgca from './dgca.json' with { type: 'json' };
import notices from './notices.json' with { type: 'json' };

export const CLIMATE = climate;
export const NOAA = noaa;
export const DGCA = dgca;
export const NOTICES = notices;
export const TABLES = [climate, noaa, dgca, notices];

export function useTable(ctx, table) {
  return ctx.tables?.[table.id] || table;
}
