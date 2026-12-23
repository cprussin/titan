import { deloadPrescription } from "@titan/adaptation-engine/deload";
import { holdPreDeload } from "@titan/adaptation-engine/hold";
import type { AdaptationOutcome } from "@titan/adaptation-engine/outcome";
import { progressExercise } from "@titan/adaptation-engine/progress-exercise";
import type { AdaptationAction } from "@titan/domain/adaptation-decision";
import type { Prescription } from "@titan/domain/prescription";
import type { ExerciseSlot, SessionTemplate } from "@titan/domain/program";
import type { ExerciseResult } from "@titan/domain/result";
import type { ProgramPosition } from "./schedule";

/** A progression/deload decision for one slot, ready for the app to persist as
 *  an `AdaptationDecision` (it adds ids, user, and timestamps). */
export type SessionDecision = {
  action: AdaptationAction;
  details: Record<string, number> | undefined;
  exerciseId: string;
  explanation: string;
  slotId: string;
};

/** How a week's place in the deload cycle bears on its loads. */
export type WeekLoading = Pick<
  ProgramPosition,
  "isDeloadWeek" | "isFirstWeekBack"
>;

type AdaptedSlot = { decision: SessionDecision; prescription: Prescription };

/**
 * Adapt one slot to its history: hold the load and cut volume on a deload week,
 * repeat the pre-deload target the week after it, and otherwise run the slot's
 * progression policy.
 */
export const adaptSlot = (
  slot: ExerciseSlot,
  history: readonly ExerciseResult[],
  week: WeekLoading,
): AdaptedSlot => {
  if (week.isDeloadWeek) {
    return deloadSlot(slot, history);
  } else {
    const adapt = week.isFirstWeekBack ? holdPreDeload : progressExercise;
    return fromOutcome(slot, adapt(slot.progression, slot.base, history));
  }
};

/**
 * How `week` bears on one slot of `template`. A slot that only some of the
 * session's rotations train is exempt from the week-after-a-deload hold: it last
 * ran before the deload, at full volume, so it has earned its progression. A
 * slot every rotation trains was just deloaded, and holds.
 */
export const slotLoading = (
  week: WeekLoading,
  template: SessionTemplate,
  slotId: string,
): WeekLoading => ({
  isDeloadWeek: week.isDeloadWeek,
  isFirstWeekBack: week.isFirstWeekBack && isTrainedWeekly(template, slotId),
});

const isTrainedWeekly = (template: SessionTemplate, slotId: string): boolean =>
  template.variants === undefined ||
  template.variants.every((variant) =>
    variant.slots.some((slot) => slot.id === slotId),
  );

const fromOutcome = (
  slot: ExerciseSlot,
  outcome: AdaptationOutcome,
): AdaptedSlot => ({
  decision: {
    action: outcome.action,
    details: outcome.details,
    exerciseId: slot.exerciseId,
    explanation: outcome.explanation,
    slotId: slot.id,
  },
  prescription: outcome.prescription,
});

const deloadSlot = (
  slot: ExerciseSlot,
  history: readonly ExerciseResult[],
): AdaptedSlot => {
  const held = heldPrescription(slot.base, history.at(-1)?.prescription);
  return {
    decision: {
      action: "deload",
      details: undefined,
      exerciseId: slot.exerciseId,
      explanation:
        "Deload week: holding the load and cutting volume by ~40–50% while keeping the movement.",
      slotId: slot.id,
    },
    prescription: deloadPrescription(held),
  };
};

/** What a deload week holds: the last session's prescription, unless it was
 *  logged in a different shape than the slot now prescribes (a carry recorded
 *  as reps before it was prescribed by time) — then the slot's base. */
const heldPrescription = (
  base: Prescription,
  last: Prescription | undefined,
): Prescription =>
  last === undefined || last.type !== base.type ? base : last;
