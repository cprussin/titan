import { describe, expect, it } from "bun:test";
import type { Prescription as PrescriptionType } from "@titan/domain/prescription";
import { Prescription } from "@titan/domain/prescription";
import { ProgressionPolicy } from "@titan/domain/progression-policy";
import type { ExerciseResult, SetResult } from "@titan/domain/result";
import { holdPreDeload } from "./hold";

const result = (
  prescription: PrescriptionType,
  sets: readonly Partial<SetResult>[] = [],
): ExerciseResult => ({
  exerciseId: "lift",
  id: "result",
  prescription,
  sets: sets.map((set, setIndex) => ({ completed: true, setIndex, ...set })),
  slotId: "slot",
});

const none = ProgressionPolicy.None();

const squat = (sets: number, weight: number) =>
  Prescription.Strength({ reps: 5, sets, weight });

describe("holdPreDeload", () => {
  it("repeats the last full session, not the deload's reduced one", () => {
    const outcome = holdPreDeload(none, squat(5, 200), [
      result(squat(5, 225)),
      result(squat(3, 225), [{ weight: 185 }]),
    ]);
    expect(outcome.action).toBe("repeat");
    expect(outcome.prescription).toEqual(squat(5, 225));
  });

  it("repeats the load actually lifted before the deload", () => {
    const outcome = holdPreDeload(none, squat(5, 200), [
      result(squat(5, 225), [{ weight: 235 }, { weight: 230 }]),
      result(squat(3, 225)),
    ]);
    expect(outcome.prescription).toEqual(squat(5, 230));
  });

  it("repeats the added load actually used on a hold", () => {
    const plank = (sets: number) =>
      Prescription.TimedHold({ holdSec: 120, sets, unit: "kg" });
    const outcome = holdPreDeload(none, plank(3), [
      result(plank(3), [{ addedWeight: 5 }]),
      result(plank(2)),
    ]);
    expect(outcome.prescription).toEqual(
      Prescription.TimedHold({
        addedWeight: 5,
        holdSec: 120,
        sets: 3,
        unit: "kg",
      }),
    );
  });

  it("drops the added load when the athlete went without it", () => {
    const pullup = (addedWeight?: number) =>
      Prescription.Bodyweight({
        reps: 6,
        sets: 3,
        ...(addedWeight === undefined ? {} : { addedWeight }),
      });
    const outcome = holdPreDeload(none, pullup(10), [
      result(pullup(10), [{ addedWeight: 0 }]),
    ]);
    expect(outcome.prescription).toEqual(pullup());
  });

  it("starts at the base when nothing was logged in the base's shape", () => {
    const carry = Prescription.TimedCarry({
      durationSec: 40,
      sets: 3,
      weight: 150,
    });
    const outcome = holdPreDeload(none, carry, [result(squat(3, 150))]);
    expect(outcome).toMatchObject({ action: "maintain", prescription: carry });
  });

  it("restores full volume when only reduced sessions were logged", () => {
    const outcome = holdPreDeload(none, squat(5, 200), [result(squat(3, 225))]);
    expect(outcome.prescription).toEqual(squat(5, 225));
  });

  it("restores the interval count and keeps the target split", () => {
    const intervals = (count: number, targetSplitSecPer500: number) =>
      Prescription.Intervals({
        count,
        recoverySec: 120,
        targetSplitSecPer500,
        workDistanceMeters: 500,
      });
    const outcome = holdPreDeload(none, intervals(6, 105), [
      result(intervals(4, 103)),
    ]);
    expect(outcome.prescription).toEqual(intervals(6, 103));
  });

  it("holds steady cardio at its last duration", () => {
    const row = (durationSec: number) =>
      Prescription.TimedCardio({ durationSec });
    const outcome = holdPreDeload(none, row(2700), [result(row(3000))]);
    expect(outcome.prescription).toEqual(row(3000));
  });
});
