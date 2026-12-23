import type { AdaptationAction } from "@titan/domain/adaptation-decision";
import type { ExerciseSlot } from "@titan/domain/program";
import type { ExerciseResult } from "@titan/domain/result";
import type { WeekLoading } from "./adapt-slot";
import { adaptSlot } from "./adapt-slot";

/** The forward adaptation for one exercise: what the engine will do
 *  the next time the lift is trained, given history through the latest session,
 *  and whether that move is a step forward (`progressed`) rather than a hold. */
export type NextAdaptation = {
  action: AdaptationAction;
  exerciseId: string;
  explanation: string;
  progressed: boolean;
  slotId: string;
};

/** The exercise-level actions that move a lift forward (heavier, more reps,
 *  longer, faster). Every other action — maintain, repeat, deload — holds. */
const PROGRESSION_ACTIONS: readonly AdaptationAction[] = [
  "increase-load",
  "increase-reps",
  "increase-duration",
  "advance-pace",
];

/**
 * Project each slot's next adaptation against history that already includes the
 * most recent session. Pure and total — one {@link NextAdaptation} per slot, in
 * the order given — so the completion screen can show what the next session does
 * to every lift and why. Unlike {@link resolveSession} this never selects a
 * variant: it projects the exact slots just trained.
 *
 * @param nextWeek - The loading of the week each slot is next trained in.
 */
export const projectNextAdaptations = (
  slots: readonly ExerciseSlot[],
  historyBySlot: (slotId: string) => readonly ExerciseResult[],
  nextWeek: (slotId: string) => WeekLoading,
): readonly NextAdaptation[] =>
  slots.map((slot) => {
    const { decision } = adaptSlot(
      slot,
      historyBySlot(slot.id),
      nextWeek(slot.id),
    );
    return {
      action: decision.action,
      exerciseId: slot.exerciseId,
      explanation: decision.explanation,
      progressed: PROGRESSION_ACTIONS.includes(decision.action),
      slotId: slot.id,
    };
  });
