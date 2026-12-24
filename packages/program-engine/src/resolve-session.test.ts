import { describe, expect, it } from "bun:test";
import { Prescription } from "@titan/domain/prescription";
import type { ExerciseSlot, SessionTemplate } from "@titan/domain/program";
import { ProgressionPolicy } from "@titan/domain/progression-policy";
import type { ExerciseResult } from "@titan/domain/result";
import { resolveSession } from "./resolve-session";

const squatSlot: ExerciseSlot = {
  base: Prescription.Strength({
    reps: 5,
    rpeTarget: 8.5,
    sets: 5,
    weight: 225,
  }),
  exerciseId: "back-squat",
  generateWarmup: true,
  id: "squat",
  progression: ProgressionPolicy.Linear({
    increment: 5,
    missesBeforeDeload: 2,
    reps: 5,
    retainOnDeload: 0.9,
    rpeCap: 8.5,
    sets: 5,
  }),
  role: "primary",
};

const template: SessionTemplate = {
  constraints: {},
  id: "heavy-lower",
  name: "Heavy Lower",
  slots: [squatSlot],
  tags: ["heavy-lower"],
  targetDurationMin: 60,
};

const metSession = (weight: number): ExerciseResult => ({
  exerciseId: "back-squat",
  id: `r-${weight}`,
  prescription: Prescription.Strength({ reps: 5, sets: 5, weight }),
  sets: Array.from({ length: 5 }, (_, setIndex) => ({
    completed: true,
    reps: 5,
    rpe: 7.5,
    setIndex,
  })),
  slotId: "squat",
});

const noHistory = () => [];

describe("resolveSession", () => {
  it("prescribes the base with generated warm-ups on week 1", () => {
    const resolved = resolveSession({
      historyBySlot: noHistory,
      isDeloadWeek: false,
      isFirstWeekBack: false,
      template,
      weekInBlock: 1,
    });
    const [exercise] = resolved.prescribedExercises;
    expect(exercise?.prescription).toMatchObject({ weight: 225 });
    expect(exercise?.warmup?.length).toBeGreaterThan(0);
    expect(resolved.estimatedDurationMin).toBeGreaterThan(0);
    expect(resolved.variantLabel).toBeUndefined();
  });

  it("advances the load and records the decision when history warrants", () => {
    const resolved = resolveSession({
      historyBySlot: (slotId) => (slotId === "squat" ? [metSession(225)] : []),
      isDeloadWeek: false,
      isFirstWeekBack: false,
      template,
      weekInBlock: 2,
    });
    expect(resolved.prescribedExercises[0]?.prescription).toMatchObject({
      weight: 230,
    });
    expect(resolved.decisions[0]).toMatchObject({
      action: "increase-load",
      exerciseId: "back-squat",
    });
  });

  it("holds load and cuts volume on a deload week", () => {
    const resolved = resolveSession({
      historyBySlot: (slotId) => (slotId === "squat" ? [metSession(225)] : []),
      isDeloadWeek: true,
      isFirstWeekBack: false,
      template,
      weekInBlock: 4,
    });
    expect(resolved.prescribedExercises[0]?.prescription).toMatchObject({
      sets: 3,
      weight: 225,
    });
    expect(resolved.decisions[0]?.action).toBe("deload");
  });

  it("repeats the pre-deload load at full volume the week after a deload", () => {
    const deloaded: ExerciseResult = {
      ...metSession(225),
      prescription: Prescription.Strength({ reps: 5, sets: 3, weight: 225 }),
    };
    const resolved = resolveSession({
      historyBySlot: () => [metSession(225), deloaded],
      isDeloadWeek: false,
      isFirstWeekBack: true,
      template,
      weekInBlock: 5,
    });
    expect(resolved.prescribedExercises[0]?.prescription).toMatchObject({
      sets: 5,
      weight: 225,
    });
    expect(resolved.decisions[0]?.action).toBe("repeat");
  });

  it("starts an untrained lift at its base the week after a deload", () => {
    const resolved = resolveSession({
      historyBySlot: noHistory,
      isDeloadWeek: false,
      isFirstWeekBack: true,
      template,
      weekInBlock: 5,
    });
    expect(resolved.prescribedExercises[0]?.prescription).toEqual(
      squatSlot.base,
    );
    expect(resolved.decisions[0]?.action).toBe("maintain");
  });

  it("exempts a rotation's own lifts from the hold, but not its weekly ones", () => {
    const weekly: ExerciseSlot = { ...squatSlot, id: "weekly" };
    const resolved = resolveSession({
      historyBySlot: () => [metSession(225)],
      isDeloadWeek: false,
      isFirstWeekBack: true,
      template: {
        constraints: {},
        id: "athletic-day",
        name: "Athletic Day",
        tags: [],
        targetDurationMin: 60,
        variants: [
          { label: "A", slots: [squatSlot, weekly] },
          { label: "B", slots: [weekly] },
        ],
      },
      weekInBlock: 5,
    });
    expect(resolved.decisions).toMatchObject([
      { action: "increase-load", slotId: "squat" },
      { action: "repeat", slotId: "weekly" },
    ]);
  });

  it("deloads the slot's own shape when the last session was logged in another", () => {
    // A farmer carry logged as reps before it was prescribed by time must not
    // drag the old rep shape into the deload week.
    const carrySlot: ExerciseSlot = {
      base: Prescription.TimedCarry({ durationSec: 40, sets: 3, weight: 150 }),
      exerciseId: "farmer-carry",
      generateWarmup: false,
      id: "carry",
      progression: ProgressionPolicy.TimedCarry({
        durationSec: 40,
        increment: 5,
        rpeCap: 8,
        sets: 3,
      }),
      role: "accessory",
    };
    const repsCarry: ExerciseResult = {
      exerciseId: "farmer-carry",
      id: "r-carry",
      prescription: Prescription.Strength({ reps: 1, sets: 3, weight: 150 }),
      sets: [{ completed: true, reps: 1, rpe: 7, setIndex: 0, weight: 150 }],
      slotId: "carry",
    };
    const resolved = resolveSession({
      historyBySlot: () => [repsCarry],
      isDeloadWeek: true,
      isFirstWeekBack: false,
      template: { ...template, slots: [carrySlot] },
      weekInBlock: 4,
    });
    expect(resolved.prescribedExercises[0]?.prescription).toEqual(
      Prescription.TimedCarry({ durationSec: 40, sets: 2, weight: 150 }),
    );
  });

  it("labels the chosen variant for a rotating session", () => {
    const rotating: SessionTemplate = {
      constraints: {},
      id: "row-intervals",
      name: "Row Intervals",
      tags: ["hard-row"],
      targetDurationMin: 50,
      variants: [
        {
          label: "Week A",
          slots: [
            {
              base: Prescription.Intervals({
                count: 6,
                recoverySec: 120,
                workDistanceMeters: 500,
              }),
              exerciseId: "row",
              generateWarmup: false,
              id: "row-slot",
              progression: ProgressionPolicy.None(),
              role: "primary",
            },
          ],
        },
      ],
    };
    const resolved = resolveSession({
      historyBySlot: noHistory,
      isDeloadWeek: false,
      isFirstWeekBack: false,
      template: rotating,
      weekInBlock: 1,
    });
    expect(resolved.variantLabel).toBe("Week A");
  });

  it("resolves the alternative the athlete chose for the session", () => {
    const chooseable: SessionTemplate = {
      alternatives: [
        {
          id: "row",
          label: "Row — 75 min",
          slots: [
            {
              base: Prescription.TimedCardio({ durationSec: 4500 }),
              exerciseId: "rower",
              generateWarmup: false,
              id: "row-slot",
              progression: ProgressionPolicy.None(),
              role: "primary",
            },
          ],
        },
        {
          id: "hike",
          label: "Mountain Hike — 90 min",
          slots: [
            {
              base: Prescription.TimedCardio({ durationSec: 5400 }),
              exerciseId: "hike",
              generateWarmup: false,
              id: "hike-slot",
              progression: ProgressionPolicy.None(),
              role: "primary",
            },
          ],
        },
      ],
      constraints: {},
      id: "long-easy-cardio",
      name: "Long Easy Cardio",
      tags: ["easy-cardio"],
      targetDurationMin: 75,
    };
    const resolved = resolveSession({
      alternativeId: "hike",
      historyBySlot: noHistory,
      isDeloadWeek: false,
      isFirstWeekBack: false,
      template: chooseable,
      weekInBlock: 1,
    });
    expect(resolved.variantLabel).toBe("Mountain Hike — 90 min");
    expect(
      resolved.prescribedExercises.map((exercise) => exercise.exerciseId),
    ).toEqual(["hike"]);
  });
});

describe("resolveSession on a weighted hold that plateaued before its ladder", () => {
  const plankSlot: ExerciseSlot = {
    base: Prescription.TimedHold({ holdSec: 60, sets: 3, unit: "kg" }),
    exerciseId: "plank",
    generateWarmup: false,
    id: "plank",
    progression: ProgressionPolicy.TimedHold({
      addWeightAfterSec: 120,
      holdIncrementSec: 10,
      sets: 3,
      startSec: 60,
      weighted: { holdIncrementSec: 5, restSec: 180, startSec: 100 },
    }),
    role: "accessory",
  };

  const heldFor = (seconds: readonly number[]): ExerciseResult => ({
    exerciseId: "plank",
    id: "r-plank",
    prescription: Prescription.TimedHold({
      addedWeight: 10,
      holdSec: 120,
      sets: 3,
      unit: "kg",
    }),
    sets: seconds.map((holdSec, setIndex) => ({
      addedWeight: 10,
      completed: true,
      holdSec,
      setIndex,
    })),
    slotId: "plank",
  });

  const prescribe = (
    last: ExerciseResult,
    week: { isDeloadWeek: boolean; isFirstWeekBack: boolean },
  ) =>
    resolveSession({
      ...week,
      historyBySlot: () => [last],
      template: { ...template, slots: [plankSlot] },
      weekInBlock: 1,
    }).prescribedExercises[0]?.prescription;

  const plank = (holdSec: number, sets: number) =>
    Prescription.TimedHold({
      addedWeight: 10,
      holdSec,
      restSec: 180,
      sets,
      unit: "kg",
    });

  it.each([
    ["a training week", false, false, 3],
    ["a deload week", true, false, 2],
    ["the week after a deload", false, true, 3],
  ])(
    "restarts at the ladder's first rung in %s",
    (_, isDeloadWeek, isFirstWeekBack, sets) => {
      expect(
        prescribe(heldFor([120, 120, 70]), { isDeloadWeek, isFirstWeekBack }),
      ).toEqual(plank(100, sets));
    },
  );

  it("holds a completed ceiling the week after a deload", () => {
    expect(
      prescribe(heldFor([120, 120, 120]), {
        isDeloadWeek: false,
        isFirstWeekBack: true,
      }),
    ).toEqual(plank(120, 3));
  });
});
