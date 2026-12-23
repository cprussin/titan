import { describe, expect, it } from "bun:test";
import { Prescription } from "@titan/domain/prescription";
import type { ExerciseSlot, ProgramVersion } from "@titan/domain/program";
import { ProgressionPolicy } from "@titan/domain/progression-policy";
import { nextTraining } from "./next-training";

const slot = (id: string): ExerciseSlot => ({
  base: Prescription.Strength({ reps: 5, sets: 5, weight: 100 }),
  exerciseId: id,
  generateWarmup: false,
  id,
  progression: ProgressionPolicy.None(),
  role: "primary",
});

const programVersion: ProgramVersion = {
  blocks: [
    {
      deloadEveryWeeks: 4,
      durationWeeks: 8,
      id: "block",
      name: "Block",
      weekTemplate: {
        days: [
          { dayOfWeek: 1, sessionTemplateId: "lower" },
          { dayOfWeek: 3, sessionTemplateId: "rotating" },
          { dayOfWeek: 5, sessionTemplateId: "lower" },
          { dayOfWeek: 6, sessionTemplateId: "choice" },
        ],
      },
    },
  ],
  createdAt: "2026-01-01T00:00:00.000Z",
  id: "version",
  programId: "program",
  sessionTemplates: [
    {
      constraints: {},
      id: "lower",
      name: "Lower",
      slots: [slot("squat")],
      tags: [],
      targetDurationMin: 60,
    },
    {
      constraints: {},
      id: "rotating",
      name: "Rotating",
      tags: [],
      targetDurationMin: 60,
      variants: [
        { label: "A", slots: [slot("press")] },
        { label: "B", slots: [slot("row")] },
      ],
    },
    {
      alternatives: [
        { id: "bike", label: "Bike", slots: [slot("bike")] },
        { id: "hike", label: "Hike", slots: [slot("hike")] },
      ],
      constraints: {},
      id: "choice",
      name: "Choice",
      tags: [],
      targetDurationMin: 60,
    },
  ],
  version: 1,
};

describe("nextTraining", () => {
  it("finds a later day of the same week", () => {
    expect(
      nextTraining(programVersion, 3, 1, "squat")?.position.weekInBlock,
    ).toBe(3);
  });

  it("moves to the following week after the slot's last day", () => {
    expect(nextTraining(programVersion, 3, 5, "squat")).toMatchObject({
      position: { isDeloadWeek: true, weekInBlock: 4 },
      template: { id: "lower" },
    });
  });

  it("skips weeks whose rotation leaves the slot out", () => {
    expect(
      nextTraining(programVersion, 3, 3, "press")?.position.weekInBlock,
    ).toBe(5);
  });

  it("counts every alternative a session offers", () => {
    expect(
      nextTraining(programVersion, 4, 6, "hike")?.position.weekInBlock,
    ).toBe(5);
  });

  it("returns undefined when the program ends first", () => {
    expect(nextTraining(programVersion, 8, 5, "squat")).toBeUndefined();
  });
});
