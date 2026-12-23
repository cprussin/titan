import { estimatePlanMinutes } from "@titan/adaptation-engine/estimate-duration";
import type { ExerciseSlot, SessionTemplate } from "@titan/domain/program";
import type { ExerciseResult } from "@titan/domain/result";
import type { PrescribedExercise } from "@titan/domain/workout-session";
import type { SessionDecision, WeekLoading } from "./adapt-slot";
import { adaptSlot, slotLoading } from "./adapt-slot";
import { selectVariant } from "./variant";
import { generateWarmup } from "./warmup";

/** The fully resolved plan for one day's session. */
export type ResolvedSession = {
  decisions: readonly SessionDecision[];
  estimatedDurationMin: number;
  prescribedExercises: readonly PrescribedExercise[];
  variantLabel: string | undefined;
};

export type ResolveSessionInput = WeekLoading & {
  /** The alternative the athlete chose, for a session that offers a choice
   *  (Long Easy Cardio). Absent until they choose, which resolves the first. */
  alternativeId?: string | undefined;
  /** The recorded history for a slot, oldest → newest. */
  historyBySlot: (slotId: string) => readonly ExerciseResult[];
  template: SessionTemplate;
  /** 1-based week within the block (drives variant rotation). */
  weekInBlock: number;
};

/**
 * Resolve a session template into today's concrete plan: pick the week's
 * variant, adapt each slot to its history and the week's loading (see
 * {@link adaptSlot}), generate barbell warm-ups, and total the estimated
 * duration. Pure — all inputs are passed in, and every adaptation is returned as
 * an explained {@link SessionDecision}.
 */
export const resolveSession = (input: ResolveSessionInput): ResolvedSession => {
  const { slots, label } = selectVariant(
    input.template,
    input.weekInBlock,
    input.alternativeId,
  );
  const resolved = slots.map((slot) =>
    resolveSlot(
      slot,
      input.historyBySlot(slot.id),
      slotLoading(input, input.template, slot.id),
    ),
  );
  const prescribedExercises = resolved.map((entry) => entry.prescribed);
  return {
    decisions: resolved.map((entry) => entry.decision),
    estimatedDurationMin: Math.ceil(estimatePlanMinutes(prescribedExercises)),
    prescribedExercises,
    variantLabel: label,
  };
};

type ResolvedSlot = {
  decision: SessionDecision;
  prescribed: PrescribedExercise;
};

const resolveSlot = (
  slot: ExerciseSlot,
  history: readonly ExerciseResult[],
  week: WeekLoading,
): ResolvedSlot => {
  const { prescription, decision } = adaptSlot(slot, history, week);
  const previous = history.at(-1);
  const warmup =
    slot.generateWarmup && prescription.type === "strength"
      ? generateWarmup(prescription.weight, prescription.unit)
      : [];
  return {
    decision,
    prescribed: {
      exerciseId: slot.exerciseId,
      prescription,
      progression: slot.progression,
      role: slot.role,
      slotId: slot.id,
      ...(previous === undefined ? {} : { previous }),
      ...(warmup.length === 0 ? {} : { warmup }),
    },
  };
};
