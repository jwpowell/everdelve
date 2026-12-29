// Browser entry point.
import { Game } from './game/game';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const game = new Game(canvas);
(window as unknown as { everdelve: Game }).everdelve = game;
game.start();
