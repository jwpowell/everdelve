// Browser entry point.
import { Game } from './game/game';
import { AudioEngine } from './audio/audio';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const game = new Game(canvas);
game.setAudio(new AudioEngine());
(window as unknown as { everdelve: Game }).everdelve = game;
game.start();
