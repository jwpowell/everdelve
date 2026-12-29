// A screen is anything that takes over input: a menu, the map, a prompt. Screens stack; the top one
// gets the input, and everything on the stack is drawn bottom to top over the (paused) world.
import type { UI } from './ui';
import type { Nav } from '../game/input';

export interface Screen {
  name: string;
  /** hides the world completely (it need not be drawn underneath) */
  opaque?: boolean;
  enter?(): void;
  leave?(): void;
  update(nav: Nav): void;
  draw(ui: UI): void;
}
