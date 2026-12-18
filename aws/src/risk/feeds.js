export const FEEDS = {
  GDACS: { id: 'GDACS', name: 'GDACS', url: 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH' },
  SACHET: { id: 'SACHET', name: 'SACHET', url: 'https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml' },
  WMO: { id: 'WMO', name: 'IMD CAP (WMO Register of Alerting Authorities)', url: 'https://cap-sources.s3.amazonaws.com/in-imd-en/rss.xml' }
};

export const NEWS = { name: 'News watch', url: 'https://www.gdeltproject.org/', checked: '2026-12-18' };

export function feedList() {
  return [FEEDS.GDACS, FEEDS.SACHET, FEEDS.WMO];
}
