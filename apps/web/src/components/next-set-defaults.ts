import type { BandLevel } from "@titan/domain/band";
import type { Prescription } from "@titan/domain/prescription";
import type { SetResult } from "@titan/domain/result";

/** Prefill values for the set the athlete is about to log. Weight carries the
 *  last set forward (load rarely changes between sets); reps and timed seconds
 *  always reset to the prescribed target rather than tracking what fatigue
 *  actually produced. */

/** The weight to prefill for the next set: the most recently logged set's load
 *  carries forward, falling back to the prescription's target for the first
 *  set (or a movement with no load). For bodyweight work and holds the load is
 *  the weight added on top of bodyweight. */
export const nextSetWeight = (
  prescription: Prescription,
  logged: readonly SetResult[],
): number => {
  const last = logged.at(-1);
  const carried =
    last === undefined ? undefined : loggedLoad(prescription, last);
  return carried ?? prescribedWeight(prescription);
};

/** The load a logged set recorded, under whichever key its shape uses: added
 *  load for bodyweight work and holds, the full load for everything else. */
export const loggedLoad = (
  prescription: Prescription,
  set: SetResult,
): number | undefined =>
  carriesAddedLoad(prescription) ? set.addedWeight : set.weight;

/** Whether a prescription's load is added on top of bodyweight — a weighted
 *  pull-up or a plate on a plank — rather than being the whole load. */
export const carriesAddedLoad = (
  prescription: Prescription,
): prescription is Extract<
  Prescription,
  { type: "bodyweight" | "timed-hold" }
> => prescription.type === "bodyweight" || prescription.type === "timed-hold";

/** The seconds to prefill for every timed set — always the prescribed target: a
 *  hold's duration, a carry's, or a conditioning bout's work time. Rep-based
 *  work and cardio pieces have none. */
export const nextSetSeconds = (prescription: Prescription): number => {
  switch (prescription.type) {
    case "timed-hold": {
      return prescription.holdSec;
    }
    case "timed-carry": {
      return prescription.durationSec;
    }
    case "timed-effort": {
      return prescription.workSec;
    }
    case "strength":
    case "bodyweight":
    case "band":
    case "timed-cardio":
    case "distance-cardio":
    case "intervals":
    case "circuit": {
      return 0;
    }
  }
};

/** The rep count to prefill for every set — always the prescribed target. */
export const nextSetReps = (prescription: Prescription): number =>
  isRepBased(prescription) ? prescription.reps : 0;

/** The bands to prefill for the next set: the ones the most recently logged set
 *  was worked against, since the athlete rarely changes band mid-exercise.
 *  `undefined` for the first set, and for a set the athlete logged without
 *  recording its bands — there is nothing to carry forward, and a band is never
 *  guessed on their behalf. */
export const nextSetBands = (
  logged: readonly SetResult[],
): readonly BandLevel[] | undefined => logged.at(-1)?.bands;

const isRepBased = (
  prescription: Prescription,
): prescription is Extract<
  Prescription,
  { type: "strength" | "bodyweight" | "band" }
> =>
  prescription.type === "strength" ||
  prescription.type === "bodyweight" ||
  prescription.type === "band";

const prescribedWeight = (prescription: Prescription): number => {
  switch (prescription.type) {
    case "strength":
    case "timed-carry": {
      return prescription.weight;
    }
    case "bodyweight":
    case "timed-hold": {
      return prescription.addedWeight ?? 0;
    }
    case "band":
    case "timed-effort":
    case "timed-cardio":
    case "distance-cardio":
    case "intervals":
    case "circuit": {
      return 0;
    }
  }
};
