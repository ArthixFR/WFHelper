/** @wfcd/items flags relics vaulted while listing their mission drops (the Citrine
 *  relics in 1.1276.6, Meso S16 and the other Tau relics in 1.1276.58); a relic that
 *  drops somewhere is not vaulted. */
export function isWfcdRelicVaulted(vaulted: boolean | undefined, dropCount: number): boolean {
  return Boolean(vaulted) && dropCount === 0;
}
