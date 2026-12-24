import { describe, expect, it } from "bun:test";
import { Prescription, prescriptionSchema } from "./prescription";

/** Strict type equality, used by the coverage harness below. */
type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Assert<T extends true> = T;

describe("Prescription constructors", () => {
  it("cover the schema union exactly (compile-time harness)", () => {
    const constructorsCoverUnion: Assert<
      Equals<
        ReturnType<(typeof Prescription)[keyof typeof Prescription]>,
        Prescription
      >
    > = true;
    expect(constructorsCoverUnion).toBe(true);
  });
});

describe("prescriptionSchema", () => {
  it("parses a strength prescription", () => {
    const value = Prescription.Strength({ reps: 5, sets: 5, weight: 225 });
    expect(prescriptionSchema.parse(value)).toEqual(value);
  });

  it("parses a metric weighted-bodyweight prescription", () => {
    const value = Prescription.Bodyweight({
      addedWeight: 10,
      reps: 6,
      sets: 4,
      unit: "kg",
    });
    expect(prescriptionSchema.parse(value)).toEqual(value);
  });

  it("defaults a bodyweight prescription's added load to pounds", () => {
    expect(
      Prescription.Bodyweight({ addedWeight: 25, reps: 6, sets: 4 }).unit,
    ).toBe("lb");
  });

  it("reads a legacy `addedWeightLb` bodyweight prescription as pounds", () => {
    expect(
      prescriptionSchema.parse({
        addedWeightLb: 25,
        reps: 6,
        sets: 4,
        type: "bodyweight",
      }),
    ).toEqual(Prescription.Bodyweight({ addedWeight: 25, reps: 6, sets: 4 }));
  });

  it("parses a metric weighted timed-hold prescription", () => {
    const value = Prescription.TimedHold({
      addedWeight: 5,
      holdSec: 120,
      sets: 3,
      unit: "kg",
    });
    expect(prescriptionSchema.parse(value)).toEqual(value);
  });

  it("reads a legacy `addedWeightLb` timed-hold prescription as pounds", () => {
    expect(
      prescriptionSchema.parse({
        addedWeightLb: 10,
        holdSec: 120,
        sets: 3,
        type: "timed-hold",
      }),
    ).toEqual(
      Prescription.TimedHold({
        addedWeight: 10,
        holdSec: 120,
        sets: 3,
        unit: "lb",
      }),
    );
  });

  it("parses a band prescription", () => {
    const value = Prescription.Band({ reps: 10, sets: 3 });
    expect(prescriptionSchema.parse(value)).toEqual(value);
  });

  it("parses a timed-carry prescription", () => {
    const value = Prescription.TimedCarry({
      durationSec: 40,
      sets: 3,
      weight: 150,
    });
    expect(prescriptionSchema.parse(value)).toEqual(value);
  });

  it("defaults a timed carry's load to pounds", () => {
    expect(
      Prescription.TimedCarry({ durationSec: 40, sets: 3, weight: 150 }).unit,
    ).toBe("lb");
  });

  it("parses a timed-hold prescription with its own rest", () => {
    const value = Prescription.TimedHold({
      addedWeight: 10,
      holdSec: 100,
      restSec: 180,
      sets: 3,
      unit: "kg",
    });
    expect(prescriptionSchema.parse(value)).toEqual(value);
  });

  it("parses a timed-effort prescription", () => {
    const value = Prescription.TimedEffort({
      restSec: 75,
      sets: 6,
      workSec: 45,
    });
    expect(prescriptionSchema.parse(value)).toEqual(value);
  });

  it("parses an intervals prescription with a work distance", () => {
    const value = Prescription.Intervals({
      count: 6,
      recoverySec: 120,
      targetSplitSecPer500: 105,
      workDistanceMeters: 500,
    });
    expect(prescriptionSchema.parse(value)).toEqual(value);
  });

  it("parses a circuit prescription", () => {
    const value = Prescription.Circuit({
      restSec: 90,
      rounds: 5,
      stations: [
        { distanceMeters: 250, exerciseId: "row" },
        { exerciseId: "burpee", reps: 10 },
      ],
    });
    expect(prescriptionSchema.parse(value)).toEqual(value);
  });

  it("rejects a strength prescription with zero sets", () => {
    expect(
      prescriptionSchema.safeParse({
        reps: 5,
        sets: 0,
        type: "strength",
        weight: 100,
      }).success,
    ).toBe(false);
  });

  it("rejects an unknown prescription type", () => {
    expect(prescriptionSchema.safeParse({ type: "yoga" }).success).toBe(false);
  });
});
