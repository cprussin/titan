import type {
  Prescription,
  TimedHoldPrescription,
} from "@titan/domain/prescription";
import type {
  ProgressionPolicy,
  TimedHoldPolicy,
} from "@titan/domain/progression-policy";
import type { ExerciseResult } from "@titan/domain/result";
import { metHoldTarget } from "./history";

/** A target to repeat, and why it differs from the one last prescribed when the
 *  hold restarts its ladder. */
export type LadderRepeat<P extends Prescription = Prescription> = {
  prescription: P;
  restart: string | undefined;
};

/** {@link repeatHoldOnLadder} for any slot: a target that isn't a timed hold is
 *  returned as given. */
export const repeatOnLadder = (
  policy: ProgressionPolicy,
  last: ExerciseResult,
  target: Prescription,
): LadderRepeat =>
  policy.kind === "timed-hold" && target.type === "timed-hold"
    ? repeatHoldOnLadder(policy, last, target)
    : { prescription: target, restart: undefined };

/**
 * Put a repeated hold on its policy's weighted ladder: a weighted hold takes the
 * ladder's rest, and one that plateaued before the ladder existed restarts at
 * its first rung. Without a ladder or added weight it is returned as given.
 *
 * @param last - The result `target` was read from.
 */
export const repeatHoldOnLadder = (
  policy: TimedHoldPolicy,
  last: ExerciseResult,
  target: TimedHoldPrescription,
): LadderRepeat<TimedHoldPrescription> => {
  if (policy.weighted === undefined || !isWeighted(target)) {
    return { prescription: target, restart: undefined };
  } else {
    const { restSec, startSec } = policy.weighted;
    return plateauedBeforeLadder(policy, last)
      ? {
          prescription: { ...target, holdSec: startSec, restSec },
          restart: `Restart at ${startSec}s with ${restSec}s rest and build back to ${policy.addWeightAfterSec}s at the same weight.`,
        }
      : { prescription: { ...target, restSec }, restart: undefined };
  }
};

/** Whether `last` earns the ladder's next rung: every set held for its target,
 *  at the policy's full volume — a deload's reduced sets don't count. */
export const earnedNextRung = (
  policy: TimedHoldPolicy,
  last: ExerciseResult,
): boolean => metHoldTarget(last) && last.sets.length >= policy.sets;

const isWeighted = (hold: TimedHoldPrescription): boolean =>
  hold.addedWeight !== undefined && hold.addedWeight > 0;

/** A ladder rung always prescribes its rest, so a ceiling hold without one was
 *  prescribed before the ladder. */
const plateauedBeforeLadder = (
  policy: TimedHoldPolicy,
  last: ExerciseResult,
): boolean =>
  last.prescription.type === "timed-hold" &&
  last.prescription.restSec === undefined &&
  last.prescription.holdSec >= policy.addWeightAfterSec &&
  !earnedNextRung(policy, last);
