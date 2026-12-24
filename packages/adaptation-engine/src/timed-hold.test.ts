import { describe, expect, it } from "bun:test";
import type { LoadUnit } from "@titan/domain/load-unit";
import { Prescription } from "@titan/domain/prescription";
import { ProgressionPolicy } from "@titan/domain/progression-policy";
import type { ExerciseResult } from "@titan/domain/result";
import { progressTimedHold } from "./timed-hold";

const policy = ProgressionPolicy.TimedHold({
  addWeightAfterSec: 120,
  holdIncrementSec: 10,
  sets: 3,
  startSec: 60,
});

const base = Prescription.TimedHold({ holdSec: 60, sets: 3, unit: "kg" });

const holdResult = (
  holdSec: number,
  opts: {
    held?: number;
    addedWeight?: number;
    heldWith?: number;
    lastHeld?: number;
    restSec?: number;
    sets?: number;
    unit?: LoadUnit;
  } = {},
): ExerciseResult => ({
  exerciseId: "plank",
  id: `r-${holdSec}`,
  prescription: Prescription.TimedHold({
    ...(opts.addedWeight === undefined
      ? {}
      : { addedWeight: opts.addedWeight }),
    ...(opts.restSec === undefined ? {} : { restSec: opts.restSec }),
    holdSec,
    sets: opts.sets ?? 3,
    unit: opts.unit ?? "kg",
  }),
  sets: Array.from({ length: opts.sets ?? 3 }, (_, setIndex) => ({
    completed: true,
    holdSec:
      setIndex === 2 && opts.lastHeld !== undefined
        ? opts.lastHeld
        : (opts.held ?? holdSec),
    setIndex,
    ...(opts.heldWith === undefined ? {} : { addedWeight: opts.heldWith }),
  })),
  slotId: "slot-plank",
});

describe("progressTimedHold", () => {
  it("starts at the base with no history", () => {
    expect(progressTimedHold(policy, base, []).prescription).toEqual(base);
  });

  it("extends the hold below the weight threshold", () => {
    const outcome = progressTimedHold(policy, base, [holdResult(60)]);
    expect(outcome.action).toBe("increase-duration");
    expect(outcome.prescription).toMatchObject({ holdSec: 70 });
  });

  it("adds weight in kilograms once the duration ceiling is reached", () => {
    const outcome = progressTimedHold(policy, base, [
      holdResult(120, { addedWeight: 5 }),
    ]);
    expect(outcome.action).toBe("increase-load");
    expect(outcome.prescription).toEqual(
      Prescription.TimedHold({
        addedWeight: 7.5,
        holdSec: 120,
        sets: 3,
        unit: "kg",
      }),
    );
  });

  it("progresses off the added load actually held", () => {
    const outcome = progressTimedHold(policy, base, [
      holdResult(120, { addedWeight: 5, heldWith: 10 }),
    ]);
    expect(outcome.prescription).toMatchObject({ addedWeight: 12.5 });
  });

  it("converts a legacy pound load to the base's kilograms", () => {
    // 10 lb ≈ 4.54 kg → 5 kg on the plate grid, then +2.5 kg.
    const outcome = progressTimedHold(policy, base, [
      holdResult(120, { addedWeight: 10, unit: "lb" }),
    ]);
    expect(outcome.prescription).toMatchObject({
      addedWeight: 7.5,
      unit: "kg",
    });
  });

  it("converts a kilogram load to a pound base", () => {
    // 5 kg ≈ 11.02 lb → 10 lb on the plate grid, then +5 lb.
    const outcome = progressTimedHold(
      policy,
      Prescription.TimedHold({ holdSec: 60, sets: 3 }),
      [holdResult(120, { addedWeight: 5 })],
    );
    expect(outcome.prescription).toMatchObject({ addedWeight: 15, unit: "lb" });
  });

  it("repeats when the holds were not completed", () => {
    const outcome = progressTimedHold(policy, base, [
      holdResult(70, { held: 40 }),
    ]);
    expect(outcome.action).toBe("repeat");
    expect(outcome.prescription).toMatchObject({ holdSec: 70 });
  });
});

describe("progressTimedHold with a weighted ladder", () => {
  const laddered = ProgressionPolicy.TimedHold({
    addWeightAfterSec: 120,
    holdIncrementSec: 10,
    sets: 3,
    startSec: 60,
    weighted: { holdIncrementSec: 5, restSec: 180, startSec: 100 },
  });

  const weightedHold = (holdSec: number, addedWeight: number) =>
    Prescription.TimedHold({
      addedWeight,
      holdSec,
      restSec: 180,
      sets: 3,
      unit: "kg",
    });

  const next = (last: ExerciseResult) =>
    progressTimedHold(laddered, base, [last]);

  it("builds an unweighted hold as before, with no prescribed rest", () => {
    expect(next(holdResult(60)).prescription).toEqual(
      Prescription.TimedHold({ holdSec: 70, sets: 3, unit: "kg" }),
    );
  });

  it("resets the hold when the first weight goes on", () => {
    expect(next(holdResult(120))).toMatchObject({
      action: "increase-load",
      prescription: weightedHold(100, 2.5),
    });
  });

  it.each([
    [100, 105],
    [105, 110],
    [110, 115],
    [115, 120],
  ])("extends a completed weighted %ds hold to %ds", (from, to) => {
    expect(
      next(holdResult(from, { addedWeight: 10, restSec: 180 })),
    ).toMatchObject({
      action: "increase-duration",
      prescription: weightedHold(to, 10),
    });
  });

  it("adds weight and resets the hold once every set reaches the ceiling", () => {
    expect(
      next(holdResult(120, { addedWeight: 10, restSec: 180 })),
    ).toMatchObject({
      action: "increase-load",
      details: { addedWeight: 12.5, holdSec: 100 },
      prescription: weightedHold(100, 12.5),
    });
  });

  it.each([110, 120])(
    "repeats a missed %ds rung at the same weight",
    (holdSec) => {
      expect(
        next(
          holdResult(holdSec, { addedWeight: 10, lastHeld: 70, restSec: 180 }),
        ),
      ).toMatchObject({
        action: "repeat",
        prescription: weightedHold(holdSec, 10),
      });
    },
  );

  it("restarts a ceiling missed before the ladder at its first rung", () => {
    const outcome = next(holdResult(120, { addedWeight: 10, lastHeld: 70 }));
    expect(outcome).toMatchObject({
      action: "repeat",
      details: { holdSec: 100 },
      prescription: weightedHold(100, 10),
    });
    expect(outcome.explanation).toBe(
      "Restart at 100s with 180s rest and build back to 120s at the same weight. End each set as soon as your lower back starts to sag, and log that time.",
    );
  });

  it("does not let a deload's reduced sets earn a step", () => {
    const outcome = next(
      holdResult(120, { addedWeight: 10, restSec: 180, sets: 2 }),
    );
    expect(outcome).toMatchObject({
      action: "repeat",
      prescription: weightedHold(120, 10),
    });
    expect(outcome.explanation).toContain("reduced sets");
  });
});
