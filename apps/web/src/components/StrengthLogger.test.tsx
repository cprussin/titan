import { describe, expect, it } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Prescription } from "@titan/domain/prescription";
import type { SetResult } from "@titan/domain/result";
import type { PrescribedExercise } from "@titan/domain/workout-session";

import type { SetBasedPrescription } from "../set-based-prescription";
import { StrengthLogger } from "./StrengthLogger";

// A scheduler the test drives by hand so it can advance the hold timer a second
// at a time without waiting on real time.
const controllableSchedule = () => {
  let onTick = () => undefined;
  const schedule = (tick: () => void) => {
    onTick = tick;
    return () => {
      onTick = () => undefined;
    };
  };
  const tick = () => {
    act(() => {
      onTick();
    });
  };
  return { schedule, tick };
};

const prescription = Prescription.Strength({ reps: 5, sets: 3, weight: 100 });

const prescribed: PrescribedExercise = {
  exerciseId: "e1",
  prescription,
  role: "primary",
  slotId: "s1",
};

const noop = () => undefined;

/** Rate the set in progress. RPE is mandatory, so every log-a-set flow taps an
 *  effort before the "Log set" action becomes available. */
const pickRpe = (value: number) => {
  fireEvent.click(screen.getByRole("button", { name: String(value) }));
};

type Overrides = {
  busy?: boolean;
  logged?: readonly SetResult[];
  onComplete?: (result: unknown) => void;
  onEditSet?: (index: number, set: SetResult) => void;
  onLogSet?: (set: SetResult) => void;
  onUndoLastSet?: () => void;
  prescription?: SetBasedPrescription;
};

const renderLogger = (overrides: Overrides = {}) => {
  const rx = overrides.prescription ?? prescription;
  return render(
    <StrengthLogger
      busy={overrides.busy ?? false}
      logged={overrides.logged ?? []}
      onComplete={overrides.onComplete ?? noop}
      onEditSet={overrides.onEditSet ?? noop}
      onLogSet={overrides.onLogSet ?? noop}
      onUndoLastSet={overrides.onUndoLastSet ?? noop}
      prescribed={{ ...prescribed, prescription: rx }}
      prescription={rx}
    />,
  );
};

const loggedSet = (fields: Partial<SetResult>): SetResult => ({
  completed: true,
  setIndex: 0,
  ...fields,
});

const exerciseProps = (
  slotId: string,
  weight: number,
  logged: readonly SetResult[],
  onLogSet: (set: SetResult) => void,
) => {
  const scoped = Prescription.Strength({ reps: 5, sets: 3, weight });
  return {
    busy: false,
    logged,
    onComplete: noop,
    onEditSet: noop,
    onLogSet,
    onUndoLastSet: noop,
    prescribed: { ...prescribed, slotId },
    prescription: scoped,
  };
};

describe(StrengthLogger, () => {
  it("withholds the log action until the set is rated", () => {
    renderLogger();
    expect(screen.getByRole("button", { name: "Log set" })).toBeDisabled();
    pickRpe(8);
    expect(screen.getByRole("button", { name: "Log set" })).toBeEnabled();
  });

  it("places the log action after the other actions", () => {
    renderLogger({
      logged: [loggedSet({ reps: 5, setIndex: 0, weight: 100 })],
    });
    expect(screen.getAllByRole("button").at(-1)).toHaveAccessibleName(
      "Log set",
    );
  });

  it("logs the rated effort with the set", async () => {
    const set = await new Promise<SetResult>((resolve) => {
      renderLogger({ onLogSet: resolve });
      pickRpe(7);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    });
    expect(set).toMatchObject({ rpe: 7, setIndex: 0 });
  });

  it("requires a fresh rating for the next set", () => {
    renderLogger();
    pickRpe(8);
    fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    expect(screen.getByRole("button", { name: "Log set" })).toBeDisabled();
  });

  it("logs the first set at the prescribed weight and reps", async () => {
    const set = await new Promise<SetResult>((resolve) => {
      renderLogger({ onLogSet: resolve });
      pickRpe(8);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    });
    expect(set).toMatchObject({
      completed: true,
      reps: 5,
      setIndex: 0,
      weight: 100,
    });
  });

  it("logs a weight typed directly into the field", async () => {
    const set = await new Promise<SetResult>((resolve) => {
      renderLogger({ onLogSet: resolve });
      fireEvent.change(screen.getByRole("textbox", { name: "Weight (lb)" }), {
        target: { value: "137.5" },
      });
      pickRpe(8);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    });
    expect(set).toMatchObject({ setIndex: 0, weight: 137.5 });
  });

  it("logs reps typed directly into the field", async () => {
    const set = await new Promise<SetResult>((resolve) => {
      renderLogger({ onLogSet: resolve });
      fireEvent.change(screen.getByRole("textbox", { name: "Reps" }), {
        target: { value: "8" },
      });
      pickRpe(9);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    });
    expect(set).toMatchObject({ reps: 8, setIndex: 0 });
  });

  it("keeps a half-typed decimal in the field instead of snapping it to an integer", () => {
    renderLogger();
    const field = screen.getByRole<HTMLInputElement>("textbox", {
      name: "Weight (lb)",
    });
    // Typing "102." commits 102 upward, but the trailing dot must survive so the
    // athlete can go on to type "102.5".
    fireEvent.change(field, { target: { value: "102." } });
    expect(field.value).toBe("102.");
  });

  it("bumps a barbell weight by a 5 kg coarse step", async () => {
    const kg = Prescription.Strength({
      reps: 5,
      sets: 3,
      unit: "kg",
      weight: 100,
    });
    const set = await new Promise<SetResult>((resolve) => {
      renderLogger({ onLogSet: resolve, prescription: kg });
      fireEvent.click(
        screen.getByRole("button", { name: "Increase Weight (kg)" }),
      );
      pickRpe(8);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    });
    expect(set).toMatchObject({ setIndex: 0, weight: 105 });
  });

  it("bumps a barbell weight by a 1 kg fine step", async () => {
    const kg = Prescription.Strength({
      reps: 5,
      sets: 3,
      unit: "kg",
      weight: 100,
    });
    const set = await new Promise<SetResult>((resolve) => {
      renderLogger({ onLogSet: resolve, prescription: kg });
      fireEvent.click(
        screen.getByRole("button", { name: "Fine increase Weight (kg)" }),
      );
      pickRpe(8);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    });
    expect(set).toMatchObject({ setIndex: 0, weight: 101 });
  });

  it("prefills a later set's weight from the last logged set while resetting reps to prescribed", async () => {
    const set = await new Promise<SetResult>((resolve) => {
      renderLogger({
        logged: [loggedSet({ reps: 3, weight: 115 })],
        onLogSet: resolve,
      });
      pickRpe(8);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    });
    expect(set).toMatchObject({ reps: 5, setIndex: 1, weight: 115 });
  });

  it("shows the sets already logged with edit controls", () => {
    renderLogger({ logged: [loggedSet({ reps: 5, weight: 100 })] });
    expect(
      screen.getByRole("button", { name: "Increase Set 1 weight" }),
    ).toBeInTheDocument();
  });

  it("edits an earlier set's weight in place", async () => {
    const edit = await new Promise<[number, SetResult]>((resolve) => {
      renderLogger({
        logged: [loggedSet({ reps: 5, weight: 100 })],
        onEditSet: (index, set) => {
          resolve([index, set]);
        },
      });
      fireEvent.click(
        screen.getByRole("button", { name: "Increase Set 1 weight" }),
      );
    });
    expect(edit[0]).toBe(0);
    expect(edit[1]).toMatchObject({ reps: 5, weight: 105 });
  });

  it("undoes the last logged set and prefills its values for re-logging", async () => {
    let undoCalled = false;
    const relogged = await new Promise<SetResult>((resolve) => {
      renderLogger({
        logged: [loggedSet({ reps: 3, weight: 120 })],
        onLogSet: resolve,
        onUndoLastSet: () => {
          undoCalled = true;
        },
      });
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      pickRpe(8);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    });
    expect(undoCalled).toBe(true);
    expect(relogged).toMatchObject({ reps: 3, weight: 120 });
  });

  it("resets the weight to the new exercise's prescribed load when the exercise changes", async () => {
    const set = await new Promise<SetResult>((resolve) => {
      const { rerender } = render(
        <StrengthLogger
          {...exerciseProps(
            "s1",
            100,
            [loggedSet({ reps: 5, weight: 140 })],
            noop,
          )}
        />,
      );
      // Switch to a different exercise (a fresh slot with nothing logged): its
      // first set must default to its own prescribed weight, not carry the
      // previous movement's 140 lb forward.
      rerender(<StrengthLogger {...exerciseProps("s2", 50, [], resolve)} />);
      pickRpe(8);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    });
    expect(set).toMatchObject({ reps: 5, setIndex: 0, weight: 50 });
  });

  describe("band work", () => {
    const pushdown = Prescription.Band({ reps: 10, sets: 3 });

    const chooseBand = async (name: string) => {
      const user = userEvent.setup();
      await user.click(screen.getByRole("combobox", { name: "Band" }));
      await user.click(screen.getByRole("option", { name }));
    };

    it("asks for a band instead of a weight", () => {
      renderLogger({ prescription: pushdown });
      expect(
        screen.queryByRole("button", { name: "Increase Weight (lb)" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("combobox", { name: "Band" }),
      ).toBeInTheDocument();
    });

    it("logs the bands chosen against the set, and no load", async () => {
      const logged: SetResult[] = [];
      renderLogger({
        onLogSet: (set) => logged.push(set),
        prescription: pushdown,
      });
      await chooseBand("Green + Red");
      pickRpe(8);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
      expect(logged[0]).toEqual({
        bands: ["green", "red"],
        completed: true,
        reps: 10,
        rpe: 8,
        setIndex: 0,
      });
    });

    it("logs a set the athlete recorded no band for", () => {
      const logged: SetResult[] = [];
      renderLogger({
        onLogSet: (set) => logged.push(set),
        prescription: pushdown,
      });
      pickRpe(8);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
      expect(logged[0]).toEqual({
        completed: true,
        reps: 10,
        rpe: 8,
        setIndex: 0,
      });
    });

    it("carries the last logged set's bands into the next one", () => {
      renderLogger({
        logged: [loggedSet({ bands: ["green", "purple"], reps: 10 })],
        prescription: pushdown,
      });
      expect(
        screen.getByRole("combobox", { name: "Band" }).textContent,
      ).toContain("Green + Purple");
    });

    it("leaves a logged band set no weight to edit", () => {
      renderLogger({
        logged: [loggedSet({ bands: ["green"], reps: 10 })],
        prescription: pushdown,
      });
      expect(
        screen.queryByRole("button", { name: "Increase Set 1 weight" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Increase Set 1 reps" }),
      ).toBeInTheDocument();
    });
  });

  it("offers the hold timer alongside the manual stepper for a timed hold", () => {
    const hold = Prescription.TimedHold({ holdSec: 30, sets: 3 });
    render(
      <StrengthLogger
        busy={false}
        logged={[]}
        onComplete={noop}
        onEditSet={noop}
        onLogSet={noop}
        onUndoLastSet={noop}
        prescribed={{ ...prescribed, prescription: hold }}
        prescription={hold}
      />,
    );
    // The timer is optional: the manual +/- stepper is still there to enter the
    // hold by hand.
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Increase Hold (sec)" }),
    ).toBeInTheDocument();
  });

  it("fills the hold from the timer's elapsed time when it is used", async () => {
    const { schedule, tick } = controllableSchedule();
    const hold = Prescription.TimedHold({ holdSec: 30, sets: 3 });
    const set = await new Promise<SetResult>((resolve) => {
      render(
        <StrengthLogger
          busy={false}
          logged={[]}
          onComplete={noop}
          onEditSet={noop}
          onLogSet={resolve}
          onUndoLastSet={noop}
          prescribed={{ ...prescribed, prescription: hold }}
          prescription={hold}
          schedule={schedule}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      for (let count = 0; count < 10; count++) {
        tick();
      }
      fireEvent.click(screen.getByRole("button", { name: "Stop" }));
      fireEvent.click(screen.getByRole("button", { name: "Use time" }));
      pickRpe(8);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    });
    expect(set).toMatchObject({ holdSec: 10, setIndex: 0 });
  });

  describe("weighted bodyweight and holds", () => {
    const plank = Prescription.TimedHold({
      addedWeight: 10,
      holdSec: 30,
      sets: 3,
      unit: "kg",
    });

    it("logs a hold's added load with its seconds", async () => {
      const set = await new Promise<SetResult>((resolve) => {
        renderLogger({ onLogSet: resolve, prescription: plank });
        fireEvent.click(
          screen.getByRole("button", { name: "Increase Added weight (kg)" }),
        );
        pickRpe(7);
        fireEvent.click(screen.getByRole("button", { name: "Log set" }));
      });
      expect(set).toEqual({
        addedWeight: 15,
        completed: true,
        holdSec: 30,
        rpe: 7,
        setIndex: 0,
      });
    });

    it("logs a bodyweight set's added load, never a weight", async () => {
      const set = await new Promise<SetResult>((resolve) => {
        renderLogger({
          onLogSet: resolve,
          prescription: Prescription.Bodyweight({
            addedWeight: 20,
            reps: 6,
            sets: 3,
          }),
        });
        pickRpe(8);
        fireEvent.click(screen.getByRole("button", { name: "Log set" }));
      });
      expect(set).toEqual({
        addedWeight: 20,
        completed: true,
        reps: 6,
        rpe: 8,
        setIndex: 0,
      });
    });

    it("edits a logged hold's added load in place", async () => {
      const edited = await new Promise<SetResult>((resolve) => {
        renderLogger({
          logged: [loggedSet({ addedWeight: 10, holdSec: 30 })],
          onEditSet: (_index, set) => {
            resolve(set);
          },
          prescription: plank,
        });
        fireEvent.click(
          screen.getByRole("button", { name: "Increase Set 1 added weight" }),
        );
      });
      expect(edited).toEqual(loggedSet({ addedWeight: 15, holdSec: 30 }));
    });

    it("hands an undone hold's added load back for re-logging", () => {
      renderLogger({
        logged: [loggedSet({ addedWeight: 12.5, holdSec: 30, rpe: 7 })],
        prescription: plank,
      });
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      expect(screen.getByLabelText("Added weight (kg)")).toHaveValue("12.5");
    });
  });

  it("asks a timed carry for weight and seconds, never reps", () => {
    const carry = Prescription.TimedCarry({
      durationSec: 40,
      sets: 3,
      weight: 150,
    });
    render(
      <StrengthLogger
        busy={false}
        logged={[]}
        onComplete={noop}
        onEditSet={noop}
        onLogSet={noop}
        onUndoLastSet={noop}
        prescribed={{ ...prescribed, prescription: carry }}
        prescription={carry}
      />,
    );
    expect(screen.getByLabelText("Weight (lb)")).toHaveValue("150");
    expect(screen.getByLabelText("Duration (sec)")).toHaveValue("40");
    expect(screen.queryByLabelText("Reps")).not.toBeInTheDocument();
  });

  it("logs a carry as its load and the seconds it was carried", async () => {
    const carry = Prescription.TimedCarry({
      durationSec: 40,
      sets: 3,
      weight: 150,
    });
    const set = await new Promise<SetResult>((resolve) => {
      render(
        <StrengthLogger
          busy={false}
          logged={[]}
          onComplete={noop}
          onEditSet={noop}
          onLogSet={resolve}
          onUndoLastSet={noop}
          prescribed={{ ...prescribed, prescription: carry }}
          prescription={carry}
        />,
      );
      pickRpe(7);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    });
    expect(set).toEqual({
      completed: true,
      durationSec: 40,
      rpe: 7,
      setIndex: 0,
      weight: 150,
    });
  });

  it("edits a logged carry's seconds in place", async () => {
    const carry = Prescription.TimedCarry({
      durationSec: 40,
      sets: 3,
      weight: 150,
    });
    const edited = await new Promise<SetResult>((resolve) => {
      render(
        <StrengthLogger
          busy={false}
          logged={[loggedSet({ durationSec: 40, setIndex: 0, weight: 150 })]}
          onComplete={noop}
          onEditSet={(_index, set) => {
            resolve(set);
          }}
          onLogSet={noop}
          onUndoLastSet={noop}
          prescribed={{ ...prescribed, prescription: carry }}
          prescription={carry}
        />,
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Decrease Set 1 duration" }),
      );
    });
    expect(edited).toMatchObject({ durationSec: 35, weight: 150 });
  });

  it("asks timed-effort work for its bout in seconds and the reps done, never a load", () => {
    const burpees = Prescription.TimedEffort({
      restSec: 75,
      sets: 6,
      workSec: 45,
    });
    renderLogger({ prescription: burpees });
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
    expect(screen.getByLabelText("Work (sec)")).toHaveValue("45");
    // The bout has no rep target, so the count starts from nothing and records
    // whatever the athlete got through.
    expect(screen.getByLabelText("Reps")).toHaveValue("0");
    expect(screen.queryByLabelText("Weight (lb)")).not.toBeInTheDocument();
  });

  it("logs a timed-effort bout as its seconds and the reps completed", async () => {
    const burpees = Prescription.TimedEffort({
      restSec: 75,
      sets: 6,
      workSec: 45,
    });
    const set = await new Promise<SetResult>((resolve) => {
      renderLogger({ onLogSet: resolve, prescription: burpees });
      fireEvent.change(screen.getByLabelText("Reps"), {
        target: { value: "12" },
      });
      pickRpe(8);
      fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    });
    expect(set).toEqual({
      completed: true,
      durationSec: 45,
      reps: 12,
      rpe: 8,
      setIndex: 0,
    });
  });

  it("edits a logged bout's seconds and reps, but never a load", () => {
    const burpees = Prescription.TimedEffort({
      restSec: 75,
      sets: 6,
      workSec: 45,
    });
    renderLogger({
      logged: [loggedSet({ durationSec: 45, reps: 12, setIndex: 0 })],
      prescription: burpees,
    });
    expect(
      screen.getByRole("button", { name: "Decrease Set 1 work" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Decrease Set 1 reps" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Decrease Set 1 weight" }),
    ).not.toBeInTheDocument();
  });

  it("completes the exercise with the logged sets", async () => {
    const logged = [
      loggedSet({ reps: 5, setIndex: 0, weight: 100 }),
      loggedSet({ reps: 5, setIndex: 1, weight: 100 }),
      loggedSet({ reps: 5, setIndex: 2, weight: 100 }),
    ];
    const result = await new Promise<{ sets: readonly SetResult[] }>(
      (resolve) => {
        renderLogger({ logged, onComplete: resolve });
        fireEvent.click(
          screen.getByRole("button", { name: "Complete exercise" }),
        );
      },
    );
    expect(result.sets).toEqual(logged);
  });

  it("withholds the controls that change logged sets while the exercise is being recorded", () => {
    renderLogger({
      busy: true,
      logged: [loggedSet({ reps: 5, setIndex: 0, weight: 100 })],
    });
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Increase Set 1 reps" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Decrease Set 1 weight" }),
    ).toBeDisabled();
    pickRpe(8);
    expect(screen.getByRole("button", { name: "Log set" })).toBeDisabled();
  });
});
