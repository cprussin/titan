import type { Prescription } from "@titan/domain/prescription";
import { Prescription as Rx } from "@titan/domain/prescription";
import type { ProgressionPolicy } from "@titan/domain/progression-policy";
import type { ExerciseResult } from "@titan/domain/result";
import { completedAddedWeight, completedWeight } from "./history";
import type { AdaptationOutcome } from "./outcome";
import { progressExercise } from "./progress-exercise";
import { repeatOnLadder } from "./weighted-ladder";

/**
 * The week-after-a-deload hold: repeat the last full-volume session at the load
 * actually worked. A deload's reduced volume earns no progression, so its
 * results are passed over; when only reduced sessions were logged, the latest
 * one's load is held at the base's volume. A slot with nothing logged in the
 * base's shape has nothing to hold, so it starts as its policy would start it.
 */
export const holdPreDeload = (
  policy: ProgressionPolicy,
  base: Prescription,
  priorResults: readonly ExerciseResult[],
): AdaptationOutcome => {
  const comparable = priorResults.filter(
    (result) => result.prescription.type === base.type,
  );
  const held =
    comparable.findLast(
      (result) => volume(result.prescription) >= volume(base),
    ) ?? comparable.at(-1);
  return held === undefined
    ? progressExercise(policy, base, [])
    : repeatHeld(policy, held, volume(base));
};

const repeatHeld = (
  policy: ProgressionPolicy,
  held: ExerciseResult,
  count: number,
): AdaptationOutcome => {
  const { prescription, restart } = repeatOnLadder(
    policy,
    held,
    atVolume(worked(held), count),
  );
  return {
    action: "repeat",
    explanation:
      restart ??
      "First week back after a deload: repeating the pre-deload target at full volume before progressing again.",
    prescription,
  };
};

/** The count a deload cuts — sets, intervals, or rounds. Steady cardio has none
 *  to cut, so every session of it counts as full. */
const volume = (prescription: Prescription): number => {
  switch (prescription.type) {
    case "strength":
    case "bodyweight":
    case "band":
    case "timed-hold":
    case "timed-carry":
    case "timed-effort": {
      return prescription.sets;
    }
    case "intervals": {
      return prescription.count;
    }
    case "circuit": {
      return prescription.rounds;
    }
    case "timed-cardio":
    case "distance-cardio": {
      return 1;
    }
  }
};

const atVolume = (prescription: Prescription, count: number): Prescription => {
  switch (prescription.type) {
    case "strength":
    case "bodyweight":
    case "band":
    case "timed-hold":
    case "timed-carry":
    case "timed-effort": {
      return { ...prescription, sets: count };
    }
    case "intervals": {
      return Rx.Intervals({ ...prescription, count });
    }
    case "circuit": {
      return Rx.Circuit({ ...prescription, rounds: count });
    }
    case "timed-cardio":
    case "distance-cardio": {
      return prescription;
    }
  }
};

/** The result's prescription at the load the athlete actually worked. */
const worked = (result: ExerciseResult): Prescription => {
  const { prescription } = result;
  switch (prescription.type) {
    case "strength":
    case "timed-carry": {
      return { ...prescription, weight: completedWeight(result) };
    }
    case "bodyweight":
    case "timed-hold": {
      const { addedWeight: _prescribed, ...unloaded } = prescription;
      const addedWeight = completedAddedWeight(result);
      return addedWeight > 0 ? { ...unloaded, addedWeight } : unloaded;
    }
    case "band":
    case "timed-effort":
    case "intervals":
    case "circuit":
    case "timed-cardio":
    case "distance-cardio": {
      return prescription;
    }
  }
};
