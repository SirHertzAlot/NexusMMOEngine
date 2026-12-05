/**
 * MasterySystem — skills grow with use (M1).
 *
 * Holds a SkillSheet per player entity (made on first sight, dropped with
 * `forget`). While an entity swims it trains Swimming, while it moves on
 * foot it trains Athletics, once per `USE_EVERY_SECONDS` of effort. Both
 * are plain-ground uses of fixed difficulty (no target, so no repeat
 * falloff); the numbers are proposed defaults. Exposure has no weather to
 * train against yet. Saved with the character (M1b, in the gateway), and
 * sent to its player as the 0x1b `skills` message (M4).
 *
 * Disciplines (M4, §2.4): a character has earned a discipline once every
 * skill it requires has reached its level (by peak: a title is kept), and
 * can use what it unlocks while the skills are there now (by value).
 */

import { defineQuery, hasComponent } from "bitecs";
import { PORTS } from "@mmo-engine/sdk";
import { LocomotionMode, type SkillLineMessage, type SkillsMessage } from "@mmo-engine/protocol";
import type { Discipline, SkillsRules } from "@mmo-engine/rules";
import { Health, Locomotion, PlayerIntent } from "../components.js";
import type { SimSystem } from "../systems.js";
import type { SystemAccess } from "../system-access.js";
import type { SimWorld } from "../world.js";
import { SkillIndex, SkillSheet, skillRowsOf } from "./mastery.js";

/** Seconds of effort that make one training use, and how hard each counts: the engine defaults (skills.json `pacing`). */
export const USE_EVERY_SECONDS = 5;
export const SWIM_DIFFICULTY = 0.4;
export const ATHLETICS_DIFFICULTY = 0.3;

type Pacing = SkillsRules["pacing"];

/** A discipline as one character has it. */
export interface DisciplineView {
  id: string;
  name: string;
  /** The skills are at its levels now: what it unlocks can be used. */
  active: boolean;
  /** Special techniques it unlocks. */
  unlocks: readonly string[];
}

export class MasterySystem implements SimSystem {
  readonly name = "mastery";
  /** The gateway's `mastery` port (`ES5q`): it asks, rather than holding this. */
  readonly [PORTS] = ["mastery"];
  readonly access: SystemAccess = {
    system: "mastery",
    reads: [
      { component: "Health", fields: ["current"] },
      { component: "Locomotion", fields: ["mode"] },
      { component: "PlayerIntent", fields: ["mx", "my", "mz"] },
    ],
    writes: [],
  };
  readonly index: SkillIndex;
  private readonly query = defineQuery([PlayerIntent, Health]);
  private readonly sheets = new Map<number, SkillSheet>();
  private readonly effort = new Map<number, number>();
  private readonly swim: number;
  private readonly athletics: number;
  /** Training from moving (skills.json `pacing`); a rules reload swaps it. */
  private pacing: Readonly<Pacing>;

  constructor(
    rules: SkillsRules,
    private readonly clock: () => number = Date.now,
    /** The rules' disciplines (disciplines.json); absent: none. */
    private disciplines: readonly Discipline[] = [],
  ) {
    this.index = new SkillIndex(rules);
    this.swim = this.index.of("swimming");
    this.athletics = this.index.of("athletics");
    this.pacing = rules.pacing ?? { useEverySeconds: USE_EVERY_SECONDS, swimmingDifficulty: SWIM_DIFFICULTY, athleticsDifficulty: ATHLETICS_DIFFICULTY };
  }

  /** New training pace (rules hot reload). */
  setPacing(pacing: Readonly<Pacing>): void {
    this.pacing = pacing;
  }

  /** The entity's skills (made empty on first ask). */
  sheetOf(eid: number): SkillSheet {
    let s = this.sheets.get(eid);
    if (!s) {
      s = new SkillSheet(this.index);
      this.sheets.set(eid, s);
    }
    return s;
  }

  /** New disciplines (rules hot reload). */
  setDisciplines(disciplines: readonly Discipline[]): void {
    this.disciplines = disciplines;
  }

  /** The disciplines `eid` has earned, in rules order. */
  disciplinesOf(eid: number): DisciplineView[] {
    const sheet = this.sheets.get(eid);
    if (!sheet) return [];
    const out: DisciplineView[] = [];
    for (const d of this.disciplines) {
      let earned = true;
      let active = true;
      for (const [id, level] of Object.entries(d.requires)) {
        const i = this.index.of(id);
        const peak = i < 0 ? 0 : sheet.peak[i];
        const now = i < 0 ? 0 : sheet.value[i];
        if (peak < level) earned = false;
        if (now < level) active = false;
      }
      if (earned) out.push({ id: d.id, name: d.name, active, unlocks: d.unlocks });
    }
    return out;
  }

  /** The disciplines `eid` hasn't earned yet, in rules order: what the character sheet shows the way to. */
  goalsOf(eid: number): Discipline[] {
    const earned = new Set(this.disciplinesOf(eid).map((d) => d.id));
    return this.disciplines.filter((d) => !earned.has(d.id));
  }

  /** The rules' discipline `id`, or undefined. */
  discipline(id: string): Discipline | undefined {
    return this.disciplines.find((d) => d.id === id);
  }

  /** Whether `eid` can use `technique` now: an active discipline of its unlocks it. */
  knows(eid: number, technique: string): boolean {
    if (!this.sheets.has(eid)) return false;
    return this.disciplinesOf(eid).some((v) => v.active && v.unlocks.includes(technique));
  }

  // ---------------------------------------------------------------------
  // The gateway's `mastery` port and the host's `MasteryService` (`ES5q`).
  //
  // Everything below answers a question the host used to answer itself by
  // reaching for `sheetOf(eid)` and reading or writing its arrays. The
  // sheet is this system's own now; a game that keeps skills some other way
  // answers the same questions however it likes.
  // ---------------------------------------------------------------------

  /** Value and peak to a tenth, which is the precision the client shows. */
  private static tenth(v: number): number {
    return Math.round(v * 10) / 10;
  }

  /** The player's own skills, familiarity and disciplines (0x1b). */
  skillsMessage(eid: number): SkillsMessage {
    const sheet = this.sheetOf(eid);
    const rules = this.index.rules;
    const requires = (r: Readonly<Record<string, number>>): { skill: string; level: number }[] =>
      Object.entries(r).map(([skill, level]) => ({ skill, level }));
    return {
      kind: "skills",
      max: rules.max,
      skills: rules.skills.map((k, i) => ({
        id: k.id,
        name: k.name,
        value: MasterySystem.tenth(sheet.value[i] as number),
        peak: MasterySystem.tenth(sheet.peak[i] as number),
      })),
      familiarity: sheet.families().map(([family, value]) => ({ family, value: Math.round(value * 1000) / 1000 })),
      disciplines: this.disciplinesOf(eid).map((d) => {
        const rule = this.discipline(d.id);
        return {
          id: d.id,
          name: d.name,
          active: d.active,
          unlocks: [...d.unlocks],
          ...(rule ? { requires: requires(rule.requires) } : {}),
        };
      }),
      toward: this.goalsOf(eid).map((d) => ({
        id: d.id,
        name: d.name,
        unlocks: [...d.unlocks],
        requires: requires(d.requires),
      })),
    };
  }

  /** The skill lines for the stats message (0x0f), in rules order. */
  skillLines(eid: number): readonly SkillLineMessage[] {
    const sheet = this.sheetOf(eid);
    return this.index.rules.skills.map((k, i) => ({
      id: k.id,
      name: k.name,
      family: k.family,
      value: MasterySystem.tenth(sheet.value[i] as number),
      peak: MasterySystem.tenth(sheet.peak[i] as number),
    }));
  }

  /** The ceiling a skill may reach. */
  skillMax(): number {
    return this.index.rules.max;
  }

  /** Every skill this game has, in rules order. */
  skillIds(): readonly string[] {
    return this.index.ids;
  }

  /** What one skill is at now; 0 when there is no such skill. */
  levelOf(eid: number, skill: string): number {
    return this.sheetOf(eid).get(skill);
  }

  /** Use: training from one act, at a difficulty, against a target. */
  train(eid: number, skill: string, difficulty: number, targetKey: number, nowMs: number): void {
    const i = this.index.of(skill);
    if (i < 0) return;
    this.sheetOf(eid).train(i, difficulty, targetKey, nowMs);
  }

  /**
   * The same act for rows belonging to nobody present: an offline gather
   * credited to whoever owns the node. New rows back, or null when the game
   * has no such skill — the host persists what it is given and reads none of
   * it.
   */
  trainSaved(rows: unknown, skill: string, difficulty: number, targetKey: number, nowMs: number): unknown | null {
    const i = this.index.of(skill);
    if (i < 0) return null;
    const sheet = new SkillSheet(this.index);
    sheet.load(skillRowsOf(rows));
    sheet.train(i, difficulty, targetKey, nowMs);
    return sheet.save();
  }

  /** A lesson's bonus points, which are outside the use curve (`RS5`). */
  grant(eid: number, skill: string, points: number, nowMs: number): void {
    const i = this.index.of(skill);
    if (i < 0) return;
    this.sheetOf(eid).grant(i, points, nowMs);
  }

  /** Set one skill outright (the `skill` admin command): a refusal, or null. */
  set(eid: number, skill: string, value: number): string | null {
    const i = this.index.of(skill);
    if (i < 0) return `no skill "${skill}" (skills: ${this.index.ids.join(", ")})`;
    const sheet = this.sheetOf(eid);
    const v = Math.min(this.index.rules.max, value);
    sheet.value[i] = v;
    sheet.peak[i] = Math.max(sheet.peak[i] as number, v);
    return null;
  }

  /** Peak every skill, as god mode does: a lifetime of use at once. */
  peakAll(eid: number): void {
    const sheet = this.sheetOf(eid);
    const max = this.index.rules.max;
    for (let i = 0; i < sheet.value.length; i++) {
      sheet.value[i] = max;
      sheet.peak[i] = max;
    }
  }

  /** How used to an item family an entity is, 0..1. */
  familiarity(eid: number, family: string): number {
    return this.sheetOf(eid).familiarity(family);
  }

  /** Note one use of an item family, which is what moves familiarity. */
  useFamily(eid: number, family: string, nowMs: number): void {
    this.sheetOf(eid).useFamily(family, nowMs);
  }

  /** What persists, as rows the host moves and does not read. */
  save(eid: number): unknown {
    return this.sheetOf(eid).save();
  }

  /** Rows back from the world record, which are as fresh as the run. */
  load(eid: number, rows: unknown): void {
    this.sheetOf(eid).load(skillRowsOf(rows));
  }

  /**
   * Rows back from the character store, after however long away: what went
   * unused fades, which is the one difference from `load`.
   */
  recall(eid: number, rows: unknown, nowMs: number): void {
    const sheet = this.sheetOf(eid);
    sheet.load(skillRowsOf(rows));
    sheet.applyDecay(nowMs);
  }

  forget(eid: number): void {
    this.sheets.delete(eid);
    this.effort.delete(eid);
  }

  step(sim: SimWorld, dtSeconds: number): void {
    const eids = this.query(sim.ecs);
    for (let i = 0; i < eids.length; i++) {
      const e = eids[i] as number;
      if (Health.current[e] <= 0) continue;
      const swimming = hasComponent(sim.ecs, Locomotion, e) && Locomotion.mode[e] === LocomotionMode.Swim;
      const moving = swimming
        ? PlayerIntent.mx[e] !== 0 || PlayerIntent.my[e] !== 0 || PlayerIntent.mz[e] !== 0
        : PlayerIntent.mx[e] !== 0 || PlayerIntent.mz[e] !== 0;
      if (!moving) continue;
      const p = this.pacing;
      const t = (this.effort.get(e) ?? 0) + dtSeconds;
      if (t < p.useEverySeconds) {
        this.effort.set(e, t);
        continue;
      }
      this.effort.set(e, t - p.useEverySeconds);
      const skill = swimming ? this.swim : this.athletics;
      if (skill >= 0) this.sheetOf(e).train(skill, swimming ? p.swimmingDifficulty : p.athleticsDifficulty, -1, this.clock());
    }
  }
}
