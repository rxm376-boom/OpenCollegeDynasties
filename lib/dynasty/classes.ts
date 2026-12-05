// A player's class the way a college roster prints it, the same in every sport: Fr, So, Jr, Sr
// (Gr after that), with RS in front once a redshirt season is behind him.
export const CLASS = ['Fr', 'So', 'Jr', 'Sr', 'Gr'];
/** `year` counts playing seasons from 0 (freshman); `rs` says a redshirt year is behind him. */
export const classLabel = (year: number, rs: boolean) =>
  (rs ? 'RS ' : '') + CLASS[Math.max(0, Math.min(4, year))];
/** A football player: his seasons in school, less the redshirt year once it is done. */
export function footballClass(p: { year: number; redshirted?: boolean; redshirt?: boolean }) {
  const behind = !!p.redshirted && !p.redshirt;
  return classLabel(behind ? p.year - 1 : p.year, behind);
}
