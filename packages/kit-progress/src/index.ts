/**
 * `@mmo-engine/kit-progress`: how a character gets better, and what pushes
 * them to act.
 *
 * Three systems, and the line between them and the engine is worth stating.
 * A `StatBook` is a field of `SimWorld` and `StatsSystem` only copies what
 * the engine already keeps into components, so both stayed behind. What a
 * *skill* is — that it grows by use at a difficulty, fades by neglect down
 * to a floor of its peak, and that a character favours some disciplines over
 * others — is a game's design, and so is being hungry. Those are here.
 *
 * The gateway reaches `MasterySystem` through the `mastery` port it declares
 * (`ES5q`), so nothing in the engine names this package.
 */
export { FAMILY_KEY, SkillIndex, type SkillSave, SkillSheet, skillRowsOf } from "./mastery.js";
export { ATHLETICS_DIFFICULTY, type DisciplineView, MasterySystem, SWIM_DIFFICULTY, USE_EVERY_SECONDS } from "./mastery-system.js";
export { type NeedKind, NeedsSystem } from "./needs-system.js";
