import { G, refs, player } from './state';
import { sfx } from '../core/audio';
import { showDialog, isDialogOpen } from './dialogs';
import { marketDialog } from './dialogs-data';
import { checkSayings } from './sayings';
import { walkUpdate, camFromPlayer } from './movement';

export function updateMarket(dt: number): void {
  walkUpdate(dt, -68, 6);
  checkSayings(player.x, player.z);
  camFromPlayer(dt);
  const city = refs.city!;
  if (player.z > -34) city.marketMet = false;
  if (player.z < -36 && !city.marketMet && G.overlay === null && !isDialogOpen()) {
    city.marketMet = true;
    sfx.coin();
    showDialog(marketDialog);
  }
}
