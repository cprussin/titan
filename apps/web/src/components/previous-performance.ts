import type { LoadUnit } from "@titan/domain/load-unit";
import type {
  BodyweightPrescription,
  StrengthPrescription,
  TimedCarryPrescription,
  TimedHoldPrescription,
} from "@titan/domain/prescription";
import type { ExerciseResult, SetResult } from "@titan/domain/result";
import { bandLabel } from "../band-label";
import { formatWeight } from "../format";

/**
 * The "last time" line for the exercise now on screen: what the athlete's best
 * working set was in their most recent session for this slot, phrased for the
 * kind of movement it is.
 *
 * The metric is read from the logged set — reps, hold time, carry duration, and
 * the *added* load of weighted bodyweight work and holds, falling back to the
 * prescription snapshot's added load for sets logged before it was recorded.
 * A bodyweight set's `weight` field is never surfaced: it is not a real load
 * (older sets carry a placeholder zero there), so reporting it would show a
 * load the athlete never lifted.
 *
 * Returns `undefined` when there is nothing meaningful to show — an empty
 * history, a cardio-style result with no per-set metric, or a strength result
 * whose sets never recorded the load they were lifted at.
 */
export const describePreviousPerformance = (
  result: ExerciseResult,
): string | undefined => {
  const { prescription } = result;
  switch (prescription.type) {
    case "strength": {
      return strengthLine(result.sets, prescription);
    }
    case "bodyweight": {
      return bodyweightLine(result.sets, prescription);
    }
    case "band": {
      return bandLine(result.sets);
    }
    case "timed-hold": {
      return timedHoldLine(result.sets, prescription);
    }
    case "timed-carry": {
      return timedCarryLine(result.sets, prescription);
    }
    case "timed-effort": {
      return timedEffortLine(result.sets);
    }
    case "timed-cardio":
    case "distance-cardio":
    case "intervals":
    case "circuit": {
      return undefined;
    }
  }
};

const strengthLine = (
  sets: readonly SetResult[],
  prescription: StrengthPrescription,
): string | undefined => {
  const top = topBy(
    recordedSets(sets),
    (set) => set.weight,
    (set) => set.reps,
  );
  return top === undefined
    ? undefined
    : `${top.reps} × ${formatWeight(top.weight, prescription.unit)}`;
};

/** The sets that recorded both figures a strength line reports. A set missing
 *  either one is passed over rather than completed from the prescription: the
 *  prescription is what was asked for, and reporting it as what was done would
 *  hand the athlete a number nobody lifted. */
const recordedSets = (
  sets: readonly SetResult[],
): readonly (SetResult & { reps: number; weight: number })[] =>
  sets.flatMap((set) =>
    set.reps === undefined || set.weight === undefined
      ? []
      : [{ ...set, reps: set.reps, weight: set.weight }],
  );

const bodyweightLine = (
  sets: readonly SetResult[],
  prescription: BodyweightPrescription,
): string | undefined => {
  const top = topBy(sets, (set) => set.reps ?? 0);
  return top === undefined || top.reps === undefined
    ? undefined
    : `${top.reps} reps${addedLoad(top.addedWeight ?? prescription.addedWeight, prescription.unit)}`;
};

/** The best band set: its reps, and the bands it was worked against when they
 *  were recorded. */
const bandLine = (sets: readonly SetResult[]): string | undefined => {
  const top = topBy(sets, (set) => set.reps ?? 0);
  return top === undefined || top.reps === undefined
    ? undefined
    : `${top.reps} reps${top.bands === undefined ? "" : ` · ${bandLabel(top.bands)}`}`;
};

const timedHoldLine = (
  sets: readonly SetResult[],
  prescription: TimedHoldPrescription,
): string | undefined => {
  const top = topBy(sets, (set) => set.holdSec ?? 0);
  return top === undefined || top.holdSec === undefined
    ? undefined
    : `${top.holdSec}s${addedLoad(top.addedWeight ?? prescription.addedWeight, prescription.unit)}`;
};

/** The best bout: the most reps got through, the longer bout breaking a tie. A
 *  conditioning bout carries no load, so the reps and the seconds are the whole
 *  line — and a bout logged before reps were counted reports its seconds alone
 *  rather than a count nobody recorded. */
const timedEffortLine = (sets: readonly SetResult[]): string | undefined => {
  const top = topBy(
    sets,
    (set) => set.reps ?? 0,
    (set) => set.durationSec ?? 0,
  );
  if (top === undefined || top.durationSec === undefined) {
    return undefined;
  } else if (top.reps === undefined) {
    return `${top.durationSec}s`;
  } else {
    return `${top.reps} reps · ${top.durationSec}s`;
  }
};

const timedCarryLine = (
  sets: readonly SetResult[],
  prescription: TimedCarryPrescription,
): string | undefined => {
  const top = topBy(
    carriedSets(sets),
    (set) => set.durationSec,
    (set) => set.weight,
  );
  return top === undefined
    ? undefined
    : `${top.durationSec} sec × ${formatWeight(top.weight, prescription.unit)}`;
};

/** The sets that recorded both figures a carry line reports. A set missing
 *  either is passed over for the same reason a strength set is: the athlete
 *  never carried a figure the prescription only asked for. */
const carriedSets = (
  sets: readonly SetResult[],
): readonly (SetResult & { durationSec: number; weight: number })[] =>
  sets.flatMap((set) =>
    set.durationSec === undefined || set.weight === undefined
      ? []
      : [{ ...set, durationSec: set.durationSec, weight: set.weight }],
  );

/** The added-load clause for a weighted bodyweight/hold movement (` +10 kg`),
 *  or empty when the movement carries no added load. */
const addedLoad = (added: number | undefined, unit: LoadUnit): string =>
  added === undefined || added === 0 ? "" : ` +${formatWeight(added, unit)}`;

/**
 * The best set by a primary metric, breaking ties with an optional secondary
 * metric (both "higher is better"). Returns `undefined` for an empty list.
 */
const topBy = <T extends SetResult>(
  sets: readonly T[],
  primary: (set: T) => number,
  secondary: (set: T) => number = () => 0,
): T | undefined =>
  sets.reduce<T | undefined>(
    (best, set) =>
      best === undefined ||
      primary(set) > primary(best) ||
      (primary(set) === primary(best) && secondary(set) > secondary(best))
        ? set
        : best,
    undefined,
  );
