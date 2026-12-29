// What is on screen while playing: health, sigils, loadout, abilities and their buttons, the boss
// bar, banners, short messages and the pedestal prompt. Small, at the edges, outlined so it reads
// over any biome, and silent when there is nothing to say.
import { UI, COL, BIOME_TINT } from './ui';
import { textWidth, fitText, wrapText } from './font';
import { ICON, ABILITY_ICON, WEAPON_ICON, MOD_ICON } from './icons';
import { Run, GEvent } from '../sim/run';
import { Player } from '../sim/player';
import { ABILITIES } from '../core/consts';
import { WEAPONS, MODS, MAX_MODS } from '../sim/arms';
import { BIOMES } from '../gen/biomes';
import { Input, Action } from '../game/input';
import { clockText, abilitiesHeld } from '../game/notes';

/** Which button an active ability sits on. */
export function slotAction(p: Player, ability: number): Action | null { return p.s0 === ability ? 'a1' : p.s1 === ability ? 'a2' : p.s2 === ability ? 'a3' : null; }

/** The "how to use it" line of an ability, with the player's real buttons written in. */
export function howText(ability: number, input: Input, p: Player | null): string {
  const act = p ? slotAction(p, ability) : null;
  const slotN = act ? act.slice(1) : '';
  let s = ABILITIES[ability].how;
  s = s.replace(/the ability button/g, act ? `[${input.label(act)}]` : 'its ability button');
  if (act && slotN && !s.includes('[')) s += ` (Ability ${slotN}: [${input.label(act)}])`;
  return s.replace(/\bJUMP\b/g, `[${input.label('jump')}]`).replace(/\bDOWN\b/g, `[${input.label('down')}]`).replace(/\bUP\b/g, `[${input.label('up')}]`);
}

/** Where the world sits under the interface: the view's top-left in world px, and interface px per world px. */
export interface Cam { x: number; y: number; s: number; }
interface Banner { title: string; sub: string; color: string; t: number; dur: number; }
interface Toast { text: string; color: string; t: number; icon?: string[]; }

export class Hud {
  private banner: Banner | null = null;
  private toasts: Toast[] = [];
  private hurt = 0;
  private lastBiome = -1;
  private said = new Set<string>();
  private denyT = 0;
  private bossHp = 1; // eased display value
  flashes = true; clock = false;

  /** Call when a run starts or is loaded. */
  reset(run: Run | null): void {
    this.banner = null; this.toasts = []; this.hurt = 0; this.said.clear(); this.denyT = 0; this.bossHp = 1;
    this.lastBiome = -1;
    if (run) this.enterRoom(run, true);
  }
  say(text: string, color: string = COL.text, icon?: string[]): void {
    this.toasts.push({ text, color, t: 0, icon });
    if (this.toasts.length > 4) this.toasts.shift();
  }
  private show(title: string, sub: string, color: string, dur = 230): void { this.banner = { title, sub, color, t: 0, dur }; }

  private enterRoom(run: Run, first: boolean): void {
    const r = run.room, b = BIOMES[r.biome];
    if (r.biome !== this.lastBiome) { this.lastBiome = r.biome; this.show(b.name, b.rule, BIOME_TINT[b.key] ?? COL.text, first ? 260 : 230); }
    if (r.feature === 'final' && !run.cleared.has(r.id)) {
      if (run.cores < run.world.coresNeeded) this.say(`The Heart is sealed: ${run.cores} of ${run.world.coresNeeded} sigils`, COL.sigil, ICON.lock);
    }
    // rooms worth a word, the first time each is seen with something still in it
    const waiting = r.pickups.some(q => !run.taken.has(q.gid));
    if (!this.said.has('room' + r.id) && waiting) {
      if (r.feature === 'shrine') { this.said.add('room' + r.id); this.say('A shrine: something to learn here', COL.ability, ICON.mShrine); }
      else if (r.feature === 'cache') { this.said.add('room' + r.id); this.say('A cache', COL.weapon, ICON.mCache); }
    }
  }

  /** Feed the events of one simulated frame. */
  onEvents(run: Run, evs: GEvent[]): void {
    for (const e of evs) {
      switch (e.k) {
        case 'room': this.enterRoom(run, false); break;
        case 'hurt': this.hurt = 14; break;
        case 'lock': {
          const r = run.room;
          if (e.a === 1 && r.boss >= 0) { const b = run.world.bosses[r.boss]; this.show(b.name, b.title, COL.bad, 200); }
          else this.show('Ambush', 'The doors hold until it is over', COL.bad, 170);
          break;
        }
        case 'cleared': this.say(e.a === 1 ? 'The warden falls. The doors open.' : 'The doors open.', COL.good); break;
        case 'unseal': this.show('The seal breaks', 'The Heart wakes', COL.sigil, 170); break;
        case 'deny': if (this.denyT === 0) { this.say('Invert will not hold here', COL.dim); this.denyT = 150; } break;
        case 'mist': if (!this.said.has('mist')) { this.said.add('mist'); this.say('The mist carries you back unharmed', COL.dim); } break;
        case 'plate': this.say(e.a === 1 ? 'A shortcut opens' : 'This way now stays open', COL.good); break;
        case 'pickup': {
          const id = e.a ?? 0;
          if (e.s === 'weapon') this.say(`Now carrying ${WEAPONS[id].name}`, COL.weapon, WEAPON_ICON[id]);
          else if (e.s === 'mod') this.say(`${MODS[id].name}: ${MODS[id].desc}`, COL.mod, MOD_ICON[id]);
          else if (e.s === 'maxhp') this.say('Health grows by one', COL.health, ICON.heart);
          else if (e.s === 'core') this.say(`Sigil ${run.cores} of ${run.world.coresNeeded}` + (run.cores >= run.world.coresNeeded ? ': the Heart can be woken' : ''), COL.sigil, ICON.sigil);
          break;
        }
      }
    }
  }
  /** One 60 Hz step of the HUD's own clocks. */
  step(): void {
    if (this.hurt > 0) this.hurt--;
    if (this.denyT > 0) this.denyT--;
    if (this.banner && ++this.banner.t >= this.banner.dur) this.banner = null;
    for (const t of this.toasts) t.t++;
    while (this.toasts.length && this.toasts[0].t > 260) this.toasts.shift();
  }

  /** quiet: something modal sits on top, so leave out the banner and the pedestal prompt */
  draw(ui: UI, run: Run, input: Input, quiet = false, cam: Cam | null = null): void {
    const p = run.player, W = ui.W, H = ui.H;
    const low = p.hp > 0 && p.hp <= 2;
    // ---- edges: low health and the sting of a hit ----
    if (low || this.hurt > 0) {
      const pulse = this.flashes ? 0.5 + 0.5 * Math.sin(ui.t * 0.11) : 0.6;
      const a = Math.max(low ? 0.1 + 0.1 * pulse : 0, this.flashes ? (this.hurt / 14) * 0.34 : 0);
      for (let i = 0; i < 4; i++) {
        const al = a * (1 - i / 4), d = i * 5, th = 5;
        ui.rect(d, d, W - d * 2, th, COL.bad, al); ui.rect(d, H - d - th, W - d * 2, th, COL.bad, al);
        ui.rect(d, d + th, th, H - d * 2 - th * 2, COL.bad, al); ui.rect(W - d - th, d + th, th, H - d * 2 - th * 2, COL.bad, al);
      }
    }
    // ---- health and sigils, top left ----
    const n = p.maxHp;
    ui.panel(4, 4, n * 9 + 5, 13, 'rgba(0,0,0,0)', COL.panelSoft);
    const blink = low && this.flashes && ((ui.t >> 3) & 1) === 0;
    for (let i = 0; i < n; i++) {
      if (i < p.hp) ui.icon(ICON.heart, 7 + i * 9, 7, blink ? '#ffffff' : COL.health);
      else ui.icon(ICON.heartEmpty, 7 + i * 9, 7, '#6a5560');
    }
    const need = run.world.coresNeeded;
    ui.panel(4, 19, need * 8 + 5, 12, 'rgba(0,0,0,0)', COL.panelSoft);
    for (let i = 0; i < need; i++) ui.icon(i < run.cores ? ICON.sigil : ICON.sigilEmpty, 7 + i * 8, 21, i < run.cores ? COL.sigil : '#5b5a48');

    // ---- short messages, left side under the sigils ----
    let ty = 36;
    for (const t of this.toasts) {
      const a = t.t < 8 ? t.t / 8 : t.t > 220 ? Math.max(0, (260 - t.t) / 40) : 1;
      let x = 6;
      if (t.icon) { ui.icon(t.icon, x, ty + (t.icon.length > 7 ? -1 : 0), t.color, 1, a); x += t.icon[0].length + 3; }
      ui.text(fitText(t.text, Math.min(250, W * 0.6)), x, ty, t.color, { outline: true, alpha: a });
      ty += 12;
    }

    // ---- the fight, top centre ----
    const boss = run.foes.find(f => f.boss >= 0 && f.hp > 0);
    if (boss) {
      const bd = run.world.bosses[boss.boss], bw = Math.min(210, Math.round(W * 0.46)), bx = (W - bw) >> 1;
      const frac = boss.hp / boss.maxHp;
      this.bossHp += (frac - this.bossHp) * 0.15;
      if (boss.sealed) {
        ui.text(`${bd.name} ${bd.title}`, W / 2, 5, COL.dim, { align: 1, outline: true });
        ui.text(`SEALED  ${run.cores}/${run.world.coresNeeded} SIGILS`, W / 2, 16, COL.sigil, { align: 1, outline: true });
      } else {
        ui.text(fitText(`${bd.name} ${bd.title}`, bw), W / 2, 5, COL.text, { align: 1, outline: true });
        ui.rect(bx - 1, 16, bw + 2, 6, COL.ink);
        ui.bar(bx, 17, bw, 4, this.bossHp, '#ffe9d6', '#2a1c22');
        ui.bar(bx, 17, bw, 4, frac, boss.trans > 0 && ((ui.t >> 2) & 1) ? '#ffffff' : COL.bad, 'rgba(0,0,0,0)');
        // one pip per phase still to come, the current one lit
        const np = bd.phases.length;
        for (let i = 0; i < np; i++) { ui.rect(bx + bw + 4 + i * 6, 16, 5, 6, COL.ink); ui.rect(bx + bw + 5 + i * 6, 17, 3, 4, i < boss.phase ? '#3a2630' : i === boss.phase ? COL.accent : COL.bad); }
        if (boss.armor > 0) ui.text('ARMOURED', W / 2, 24, COL.dim, { align: 1, outline: true });
      }
    } else {
      this.bossHp = 1;
      if (run.fight.state === 2) {
        const left = run.foes.filter(f => f.hp > 0).length;
        ui.text(`AMBUSH  ${left} LEFT`, W / 2, 6, COL.bad, { align: 1, outline: true });
      }
    }

    // ---- banner ----
    const b = this.banner;
    if (b && !quiet) {
      const a = b.t < 18 ? b.t / 18 : b.t > b.dur - 40 ? Math.max(0, (b.dur - b.t) / 40) : 1;
      const y = boss || run.fight.state === 2 ? 40 : 30;
      const tw = Math.max(textWidth(b.title) * 2, textWidth(b.sub)) + 24;
      ui.rect((W - tw) / 2, y - 4, tw, 36, COL.ink, 0.45 * a);
      ui.rect((W - tw) / 2, y - 4, tw, 1, b.color, 0.8 * a); ui.rect((W - tw) / 2, y + 31, tw, 1, b.color, 0.8 * a);
      ui.text(b.title, W / 2, y, b.color, { align: 1, scale: 2, outline: true, alpha: a });
      ui.text(b.sub, W / 2, y + 20, COL.text, { align: 1, outline: true, alpha: a });
    }

    // ---- weapon and modifiers, bottom left ----
    const by = H - 18;
    ui.text(WEAPONS[run.weapon].name, 6, by - 11, COL.weapon, { outline: true });
    ui.panel(4, by, 15, 15, COL.weapon, COL.panel);
    ui.icon(WEAPON_ICON[run.weapon], 7, by + 3, COL.weapon);
    for (let i = 0; i < MAX_MODS; i++) {
      const x = 22 + i * 13, m = run.mods[i];
      ui.panel(x, by + 2, 11, 11, m === undefined ? '#2a2f45' : COL.mod, COL.panelSoft);
      if (m !== undefined) ui.icon(MOD_ICON[m], x + 2, by + 4, COL.mod);
    }

    // ---- abilities, bottom right ----
    const held = abilitiesHeld(run);
    let ax = W - 5 - held.length * 17;
    for (const a of held) {
      const act = slotAction(p, a);
      ui.panel(ax, by, 15, 15, act ? COL.ability : '#3f6f80', COL.panel);
      ui.icon(ABILITY_ICON[a], ax + 3, by + 3, COL.ability);
      if (act) { const lab = input.label(act), w = ui.keycapWidth(lab); ui.keycap(lab, ax + 7 - (w >> 1), by - 13); }
      ax += 17;
    }

    // ---- the first moments of a run: which buttons do what ----
    if (!quiet && run.frame < 600 && run.stats.rooms <= 1 && run.near < 0 && !run.over) {
      const a = run.frame < 20 ? run.frame / 20 : run.frame > 540 ? (600 - run.frame) / 60 : 1;
      const parts: [string, string][] = [[input.label('left') + input.label('right'), 'move'], [input.label('jump'), 'jump'], [input.label('fire'), 'fire'], [input.label('map'), 'map'], [input.label('pause'), 'pause']];
      let tw = -8;
      for (const [k, t] of parts) tw += ui.keycapWidth(k) + 3 + textWidth(t) + 8;
      let x = Math.round((W - tw) / 2);
      for (const [k, t] of parts) { x += ui.keycap(k, x, 68, false, a) + 3; x += ui.text(t, x, 69, COL.text, { outline: true, alpha: a }) + 8; }
    }

    // ---- clock, top right ----
    if (this.clock) ui.text(clockText(run.frame), W - 6, 6, COL.dim, { align: 2, outline: true });

    // ---- pedestal prompt, bottom centre ----
    if (run.near >= 0 && !run.over && !quiet) this.prompt(ui, run, input, cam);
  }

  private prompt(ui: UI, run: Run, input: Input, cam: Cam | null): void {
    const pk = run.room.pickups.find(q => q.gid === run.near);
    if (!pk) return;
    const here = run.swapped.get(pk.gid) ?? pk.id;
    const isW = pk.kind === 'weapon';
    const name = isW ? WEAPONS[here].name : MODS[here].name, desc = isW ? WEAPONS[here].desc : MODS[here].desc;
    const col = isW ? COL.weapon : COL.mod;
    let verb = 'Take', after: string, can = true;
    if (isW) { verb = 'Swap for'; after = `Your ${WEAPONS[run.weapon].name} stays here.`; }
    else if (run.mods.includes(here)) { can = false; after = 'You already carry this one.'; }
    else if (run.mods.length < MAX_MODS) after = `Modifier ${run.mods.length + 1} of ${MAX_MODS}.`;
    else { verb = 'Swap for'; after = `Gives up your oldest, ${MODS[run.mods[0]].name}, which stays here.`; }
    const W = ui.W, w = Math.min(250, W - 150);
    const lines = wrapText(desc, w - 12);
    const h = 26 + lines.length * 10;
    // by the pedestal, clear of the player: above their head if there is room, else under their feet
    let x = (W - w) >> 1, y = ui.H - h - 22;
    if (cam) {
      const px = Math.round((pk.x - cam.x) * cam.s), py = Math.round((run.player.y - cam.y) * cam.s), gap = Math.round(22 * cam.s);
      x = Math.max(4, Math.min(W - w - 4, px - (w >> 1)));
      y = py - gap - h;
      const below = y < 36;
      if (below) y = Math.min(ui.H - h - 22, py + gap);
      const nx = Math.max(x + 6, Math.min(x + w - 11, px - 2));
      for (let i = 0; i < 3; i++) ui.rect(nx + i, below ? y - 3 + i : y + h + 2 - i, 5 - i * 2, 1, col);
    }
    ui.panel(x, y, w, h, col);
    let cx = x + 6;
    if (can) { cx += ui.keycap(input.label('up'), cx, y + 4, true) + 4; cx += ui.text(verb, cx, y + 5, COL.text) + 5; }
    ui.icon(isW ? WEAPON_ICON[here] : MOD_ICON[here], cx, y + (isW ? 4 : 5), col); cx += (isW ? 9 : 7) + 4;
    ui.text(name, cx, y + 5, col);
    ui.text(isW ? 'WEAPON' : 'MODIFIER', x + w - 6, y + 5, COL.faint, { align: 2 });
    let ly = y + 17;
    for (const l of lines) { ui.text(l, x + 6, ly, COL.text); ly += 10; }
    ui.text(fitText(after, w - 12), x + 6, ly, COL.dim);
  }
}
