import { snapshot } from './db';
import { Portfolio } from './calc/engine';
import { XLSX, buildReport } from './excel';

/** The Excel report of what is on this device now, or null when it is turned off. */
export async function reportBlob(): Promise<Blob | null> {
  const s = await snapshot();
  if (s.settings.excelReport === false) return null;
  return new Blob([await buildReport(new Portfolio(s), s.settings.reportCcy)], { type: XLSX });
}
