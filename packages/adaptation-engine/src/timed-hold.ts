import type { LoadUnit } from "@titan/domain/load-unit";
import { kgToLb, lbToKg, loadStep } from "@titan/domain/load-unit";
import type {
  Prescription,
  TimedHoldPrescription,
} from "@titan/domain/prescription";
import { Prescription as Rx } from "@titan/domain/prescription";
import type { TimedHoldPolicy } from "@titan/domain/progression-policy";
import type { ExerciseResult } from "@titan/domain/result";
import { completedAddedWeight, metHoldTarget, mostRecent } from "./history";
import type { AdaptationOutcome } from "./outcome";
import { roundLoad } from "./round-load";
import { earnedNextRung, repeatHoldOnLadder } from "./weighted-ladder";

/**
 * Timed-hold progression (plank): extend the hold by `holdIncrementSec` each
 * session until it reaches `addWeightAfterSec`, then keep the hold at that
 * duration and add one plate step ({@link loadStep}) of weight instead. A policy
 * with a `weighted` ladder resets the hold on every weight increase and rebuilds
 * it in that ladder's own steps. Load stays in the base's unit; a prior load in
 * another unit (pre-kilogram pounds) is converted onto the base's plate grid.
 */
export const progressTimedHold = (
  policy: TimedHoldPolicy,
  base: Prescription,
  priorResults: readonly ExerciseResult[],
): AdaptationOutcome => {
  if (base.type === "timed-hold") {
    const last = mostRecent(priorResults);
    return last === undefined || last.prescription.type !== "timed-hold"
      ? {
          action: "maintain",
          explanation: `Starting planks at ${policy.startSec}s for ${policy.sets} sets.`,
          prescription: base,
        }
      : withFormCue(policy, decide(policy, base.unit, last, last.prescription));
  } else {
    throw new Error(
      `timed-hold policy requires a timed-hold base, got ${base.type}`,
    );
  }
};

const decide = (
  policy: TimedHoldPolicy,
  unit: LoadUnit,
  last: ExerciseResult,
  lastPrescription: TimedHoldPrescription,
): AdaptationOutcome => {
  const { holdSec } = lastPrescription;
  const addedWeight = priorLoad(last, lastPrescription.unit, unit);
  const ladder = addedWeight > 0 ? policy.weighted : undefined;
  const earned =
    ladder === undefined ? metHoldTarget(last) : earnedNextRung(policy, last);

  if (!earned) {
    return repeat(policy, last, holdAt(policy, unit, holdSec, addedWeight));
  } else if (holdSec >= policy.addWeightAfterSec) {
    return addWeight(policy, unit, holdSec, addedWeight);
  } else {
    const next = holdSec + (ladder ?? policy).holdIncrementSec;
    return {
      action: "increase-duration",
      details: { fromSec: holdSec, toSec: next },
      explanation: `Extend planks from ${holdSec}s to ${next}s.`,
      prescription: holdAt(policy, unit, next, addedWeight),
    };
  }
};

/** A weighted ladder steps on the seconds logged, so its athlete is told which
 *  seconds count. */
const withFormCue = (
  policy: TimedHoldPolicy,
  outcome: AdaptationOutcome,
): AdaptationOutcome =>
  policy.weighted !== undefined &&
  outcome.prescription.type === "timed-hold" &&
  outcome.prescription.addedWeight !== undefined
    ? {
        ...outcome,
        explanation: `${outcome.explanation} End each set as soon as your lower back starts to sag, and log that time.`,
      }
    : outcome;

const repeat = (
  policy: TimedHoldPolicy,
  last: ExerciseResult,
  target: TimedHoldPrescription,
): AdaptationOutcome => {
  const { prescription, restart } = repeatHoldOnLadder(policy, last, target);
  return {
    action: "repeat",
    details: { holdSec: prescription.holdSec },
    explanation:
      restart ??
      `Repeat ${prescription.holdSec}s holds: ${metHoldTarget(last) ? "last session's reduced sets don't earn a step" : "last session's holds weren't completed"}.`,
    prescription,
  };
};

const addWeight = (
  policy: TimedHoldPolicy,
  unit: LoadUnit,
  holdSec: number,
  addedWeight: number,
): AdaptationOutcome => {
  const step = loadStep(unit);
  const weight = addedWeight + step;
  const nextHold = policy.weighted?.startSec ?? holdSec;
  return {
    action: "increase-load",
    details: { addedWeight: weight, holdSec: nextHold },
    explanation:
      policy.weighted === undefined
        ? `Hold at ${holdSec}s and add ${step} ${unit} (to ${weight} ${unit}): the duration ceiling is reached.`
        : `Add ${step} ${unit} (to ${weight} ${unit}) and rebuild from ${nextHold}s: every set reached ${holdSec}s.`,
    prescription: holdAt(policy, unit, nextHold, weight),
  };
};

const holdAt = (
  policy: TimedHoldPolicy,
  unit: LoadUnit,
  holdSec: number,
  addedWeight: number,
): TimedHoldPrescription =>
  Rx.TimedHold({
    ...(addedWeight > 0 ? { addedWeight } : {}),
    ...(addedWeight > 0 && policy.weighted !== undefined
      ? { restSec: policy.weighted.restSec }
      : {}),
    holdSec,
    sets: policy.sets,
    unit,
  });

/** The last hold's worked added load in `unit`, re-gridded when it was stored
 *  in the other unit. */
const priorLoad = (
  last: ExerciseResult,
  lastUnit: LoadUnit,
  unit: LoadUnit,
): number => {
  const load = completedAddedWeight(last);
  return lastUnit === unit
    ? load
    : roundLoad(unit === "kg" ? lbToKg(load) : kgToLb(load), unit);
};
