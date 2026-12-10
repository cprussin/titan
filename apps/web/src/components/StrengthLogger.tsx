"use client";

import { MinusIcon } from "@phosphor-icons/react/dist/ssr/Minus";
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus";
import type { BandLevel } from "@titan/domain/band";
import type { LoadUnit } from "@titan/domain/load-unit";
import { coarseLoadStep, fineLoadStep } from "@titan/domain/load-unit";
import type { ExerciseResult, SetResult } from "@titan/domain/result";
import type { PrescribedExercise } from "@titan/domain/workout-session";
import { useState } from "react";
import { css } from "../../styled-system/css";
import { hstack, vstack } from "../../styled-system/patterns";
import type { SetBasedPrescription } from "../set-based-prescription";
import type { ScheduleTick } from "../tick-scheduler";
import { Button } from "../ui";
import { BandPicker } from "./BandPicker";
import { EffortTimer } from "./EffortTimer";
import {
  carriesAddedLoad,
  loggedLoad,
  nextSetBands,
  nextSetReps,
  nextSetSeconds,
  nextSetWeight,
} from "./next-set-defaults";
import { RpePicker } from "./RpePicker";
import { WorkoutActionBar } from "./WorkoutActionBar";

type Props = {
  busy: boolean;
  logged: readonly SetResult[];
  onComplete: (result: ExerciseResult) => void;
  /** Replace an already-logged set (edit an earlier row). */
  onEditSet: (index: number, set: SetResult) => void;
  onLogSet: (set: SetResult) => void;
  /** Drop the most recently logged set (the Back affordance). */
  onUndoLastSet: () => void;
  prescribed: PrescribedExercise;
  prescription: SetBasedPrescription;
  /** Tick scheduler for the effort timer, injected for testing; defaults to a
   *  1s `setInterval` inside {@link EffortTimer}. */
  schedule?: ScheduleTick;
};

/**
 * Logs one strength-style exercise, set by set: a prefilled input for the set
 * in progress (weight carried from the last set, reps reset to the prescribed
 * target), the sets already logged shown above it with inline edit controls, and
 * a Back affordance that undoes the last set and hands its values back for
 * re-logging.
 *
 * RPE is mandatory: unlike the load and rep inputs there is nothing sensible to
 * prefill an effort rating with, so it re-seeds to unset for every set and the
 * "Log set" action stays disabled until the athlete rates the one just done.
 */
export const StrengthLogger = ({
  busy,
  logged,
  onComplete,
  onEditSet,
  onLogSet,
  onUndoLastSet,
  prescribed,
  prescription,
  schedule,
}: Props) => {
  const sets = prescription.sets;
  const done = logged.length;
  const isTimed = isTimedPrescription(prescription);
  const unit = loadUnitOf(prescription);
  const [weight, setWeight] = useState(nextSetWeight(prescription, logged));
  const [reps, setReps] = useState(nextSetReps(prescription));
  const [seconds, setSeconds] = useState(nextSetSeconds(prescription));
  const [bands, setBands] = useState(nextSetBands(logged));
  const [rpe, setRpe] = useState<number | undefined>(undefined);

  // Carryover is scoped to a single exercise: within one movement the inputs
  // hold the last set's load, but moving on to a different exercise re-seeds
  // them to that exercise's prescribed targets rather than dragging the
  // previous movement's weight forward. Tracking the slot id and re-seeding
  // when it changes is React's "adjust state during render" pattern for a
  // prop-driven reset.
  const [slotId, setSlotId] = useState(prescribed.slotId);
  if (slotId !== prescribed.slotId) {
    setSlotId(prescribed.slotId);
    setWeight(nextSetWeight(prescription, logged));
    setReps(nextSetReps(prescription));
    setSeconds(nextSetSeconds(prescription));
    setBands(nextSetBands(logged));
    setRpe(undefined);
  }

  const logSet = () => {
    // The action is disabled until the set is rated, so an unrated set reaching
    // here is a broken invariant rather than a set to log without an RPE.
    if (rpe === undefined) {
      throw new Error("Log set pressed before the set was rated");
    } else {
      onLogSet({
        completed: true,
        rpe,
        setIndex: done,
        ...setMetrics(prescription, { bands, reps, seconds, weight }),
      });
      setRpe(undefined);
    }
  };

  const back = () => {
    const last = logged.at(-1);
    if (last === undefined) {
      throw new Error("Back pressed with no logged set to undo");
    } else {
      const lastLoad = loggedLoad(prescription, last);
      if (lastLoad !== undefined) {
        setWeight(lastLoad);
      }
      if (last.reps !== undefined) {
        setReps(last.reps);
      }
      const lastSeconds = loggedSeconds(last);
      if (lastSeconds !== undefined) {
        setSeconds(lastSeconds);
      }
      setBands(last.bands);
      setRpe(last.rpe);
      onUndoLastSet();
    }
  };

  const complete = () => {
    onComplete({
      exerciseId: prescribed.exerciseId,
      id: crypto.randomUUID(),
      prescription,
      sets: [...logged],
      slotId: prescribed.slotId,
    });
  };

  return (
    <div className={rootStyles}>
      {logged.length > 0 && (
        <LoggedSets
          busy={busy}
          onEditSet={onEditSet}
          prescription={prescription}
          sets={logged}
          unit={unit}
        />
      )}
      <p className={setCountStyles}>
        {done >= sets ? "All sets logged" : `Set ${done + 1} of ${sets}`}
      </p>
      {done < sets && (
        <div className={vstack({ alignItems: "stretch", gap: 3 })}>
          {unit !== undefined && (
            <Stepper
              fineStep={fineLoadStep(unit)}
              label={`${loadNoun(prescription)} (${unit})`}
              onChange={setWeight}
              step={coarseLoadStep}
              value={weight}
            />
          )}
          {prescription.type === "band" && (
            <BandPicker onChange={setBands} value={bands} />
          )}
          {isTimed && (
            <div className={vstack({ alignItems: "stretch", gap: 3 })}>
              <EffortTimer
                onUse={setSeconds}
                schedule={schedule}
                targetSeconds={nextSetSeconds(prescription)}
              />
              <Stepper
                label={secondsLabel(prescription)}
                onChange={setSeconds}
                step={5}
                value={seconds}
              />
            </div>
          )}
          {logsReps(prescription) && (
            <Stepper label="Reps" onChange={setReps} step={1} value={reps} />
          )}
          <RpePicker onChange={setRpe} value={rpe} />
        </div>
      )}
      {/* Back, log, and finish actions pin to the bottom of the screen so the
          primary controls stay under the thumb while the logged sets scroll
          above, shared evenly across a single row. "Log set" sits rightmost,
          where the thumb rests.
          While the exercise is being recorded, every control that would change
          the sets stands down: the save reports them as they stood when it was
          issued, so a change made behind it would be lost. */}
      <WorkoutActionBar>
        {done > 0 && (
          <Button disabled={busy} onClick={back} size="lg" variant="outline">
            Back
          </Button>
        )}
        <Button
          disabled={done === 0}
          loading={busy}
          onClick={complete}
          size="lg"
          variant={done >= sets ? "success" : "outline"}
        >
          {done >= sets ? "Complete exercise" : "Finish early"}
        </Button>
        {done < sets && (
          <Button
            disabled={busy || rpe === undefined}
            onClick={logSet}
            size="lg"
            variant="accent"
          >
            Log set
          </Button>
        )}
      </WorkoutActionBar>
    </div>
  );
};

/** The timed shapes: the seconds the athlete works for are the set's measure,
 *  whether the load is held still, walked, or worked through a conditioning
 *  bout. */
type TimedPrescription = Extract<
  SetBasedPrescription,
  { type: "timed-hold" | "timed-carry" | "timed-effort" }
>;

const isTimedPrescription = (
  prescription: SetBasedPrescription,
): prescription is TimedPrescription =>
  prescription.type === "timed-hold" ||
  prescription.type === "timed-carry" ||
  prescription.type === "timed-effort";

/** The unit the load input works in, or `undefined` for a movement the athlete
 *  enters no load for — band work, a conditioning bout. Bodyweight work and
 *  holds take the load added on top of bodyweight, zero when unweighted. */
const loadUnitOf = (
  prescription: SetBasedPrescription,
): LoadUnit | undefined => {
  switch (prescription.type) {
    case "strength":
    case "timed-carry":
    case "bodyweight":
    case "timed-hold": {
      return prescription.unit;
    }
    case "band":
    case "timed-effort": {
      return undefined;
    }
  }
};

/** What the load input is called: the whole load, or for bodyweight work and
 *  holds the weight added on top of bodyweight. */
const loadNoun = (prescription: SetBasedPrescription): string =>
  carriesAddedLoad(prescription) ? "Added weight" : "Weight";

/** The load an edit to an already-logged set writes back to, under the key its
 *  shape records load in. */
const editedLoad = (
  prescription: SetBasedPrescription,
  load: number,
): SetMetrics =>
  carriesAddedLoad(prescription) ? { addedWeight: load } : { weight: load };

/** Whether a set of this shape records a rep count. Conditioning bouts count
 *  their reps like rep work does — there is no target to hit, but what the
 *  athlete got through in the time is the measure of the bout. A hold and a
 *  carry are judged on time alone. */
const logsReps = (prescription: SetBasedPrescription): boolean =>
  prescription.type !== "timed-hold" && prescription.type !== "timed-carry";

/** What the seconds are called for a timed movement: a plank is held, a carry
 *  is walked for a duration, a conditioning bout is worked. */
const secondsNoun = (prescription: TimedPrescription): string => {
  switch (prescription.type) {
    case "timed-hold": {
      return "Hold";
    }
    case "timed-carry": {
      return "Duration";
    }
    case "timed-effort": {
      return "Work";
    }
  }
};

const secondsLabel = (prescription: TimedPrescription): string =>
  `${secondsNoun(prescription)} (sec)`;

/** The figures a logged set carries for the shape it was worked in. Reps and
 *  seconds never appear together: a carry is measured in seconds under load, a
 *  hold in seconds alone, and rep work in reps. */
type SetMetrics = Pick<
  SetResult,
  "addedWeight" | "bands" | "durationSec" | "holdSec" | "reps" | "weight"
>;

const setMetrics = (
  prescription: SetBasedPrescription,
  entered: {
    bands: readonly BandLevel[] | undefined;
    reps: number;
    seconds: number;
    weight: number;
  },
): SetMetrics => {
  switch (prescription.type) {
    case "timed-hold": {
      return { addedWeight: entered.weight, holdSec: entered.seconds };
    }
    case "timed-carry": {
      return { durationSec: entered.seconds, weight: entered.weight };
    }
    case "timed-effort": {
      return { durationSec: entered.seconds, reps: entered.reps };
    }
    case "band": {
      // The bands are recorded only when the athlete picked them; an unchosen
      // band is left off the set rather than stored as an empty choice.
      return entered.bands === undefined
        ? { reps: entered.reps }
        : { bands: [...entered.bands], reps: entered.reps };
    }
    case "bodyweight": {
      return { addedWeight: entered.weight, reps: entered.reps };
    }
    case "strength": {
      return { reps: entered.reps, weight: entered.weight };
    }
  }
};

/** The seconds a logged set recorded, under whichever key its shape uses. */
const loggedSeconds = (set: SetResult): number | undefined =>
  set.durationSec ?? set.holdSec;

/** The seconds field an edit to an already-logged timed set writes back to: a
 *  hold records its seconds under `holdSec`, work against the clock under
 *  `durationSec`. */
const editedSeconds = (
  prescription: TimedPrescription,
  seconds: number,
): SetMetrics =>
  prescription.type === "timed-hold"
    ? { holdSec: seconds }
    : { durationSec: seconds };

type LoggedSetsProps = {
  /** Whether the exercise is being recorded — see the action bar above, where
   *  every control that changes the sets stands down until the save settles. */
  busy: boolean;
  onEditSet: (index: number, set: SetResult) => void;
  prescription: SetBasedPrescription;
  sets: readonly SetResult[];
  unit: string | undefined;
};

/** The sets logged so far, each editable in place so a mistake on an earlier
 *  set can be corrected without re-doing the exercise. */
const LoggedSets = ({
  busy,
  onEditSet,
  prescription,
  sets,
  unit,
}: LoggedSetsProps) => (
  <div className={vstack({ alignItems: "stretch", gap: 2 })}>
    <span className={loggedTitleStyles}>Logged</span>
    {sets.map((set, index) => (
      <LoggedSetRow
        busy={busy}
        index={index}
        key={set.setIndex}
        onEditSet={onEditSet}
        prescription={prescription}
        set={set}
        unit={unit}
      />
    ))}
  </div>
);

type LoggedSetRowProps = {
  busy: boolean;
  index: number;
  onEditSet: (index: number, set: SetResult) => void;
  prescription: SetBasedPrescription;
  set: SetResult;
  unit: string | undefined;
};

const LoggedSetRow = ({
  busy,
  index,
  onEditSet,
  prescription,
  set,
  unit,
}: LoggedSetRowProps) => (
  <div className={loggedRowStyles}>
    <span className={loggedRowLabelStyles}>Set {index + 1}</span>
    <div className={hstack({ gap: 3 })}>
      {unit !== undefined && (
        <MiniStepper
          disabled={busy}
          label={`Set ${index + 1} ${loadNoun(prescription).toLowerCase()}`}
          onChange={(value) =>
            onEditSet(index, { ...set, ...editedLoad(prescription, value) })
          }
          step={coarseLoadStep}
          suffix={unit}
          value={loggedLoad(prescription, set) ?? 0}
        />
      )}
      {isTimedPrescription(prescription) && (
        <MiniStepper
          disabled={busy}
          label={`Set ${index + 1} ${secondsNoun(prescription).toLowerCase()}`}
          onChange={(value) =>
            onEditSet(index, { ...set, ...editedSeconds(prescription, value) })
          }
          step={5}
          suffix="s"
          value={loggedSeconds(set) ?? 0}
        />
      )}
      {logsReps(prescription) && (
        <MiniStepper
          disabled={busy}
          label={`Set ${index + 1} reps`}
          onChange={(value) => onEditSet(index, { ...set, reps: value })}
          step={1}
          value={set.reps ?? 0}
        />
      )}
    </div>
  </div>
);

type StepperProps = {
  /** When set, renders a second, smaller pair of +/- controls that nudge the
   *  value by this amount — the fine adjustment alongside the coarse `step`. */
  fineStep?: number | undefined;
  label: string;
  onChange: (value: number) => void;
  step: number;
  value: number;
};

const Stepper = ({ fineStep, label, onChange, step, value }: StepperProps) => {
  // The glowing value doubles as a text field so the athlete can type an exact
  // load or rep count. `draft` holds the raw text while editing; `seenValue`
  // tracks the numeric value we last emitted so an incoming `value` we *didn't*
  // originate (a +/- press, or the parent re-seeding for a new set) re-seeds the
  // field, while a mid-typed "12." the athlete is still completing is left be.
  const [draft, setDraft] = useState(() => String(value));
  const [seenValue, setSeenValue] = useState(value);
  if (seenValue !== value) {
    setSeenValue(value);
    setDraft(String(value));
  }

  const edit = (raw: string) => {
    setDraft(raw);
    const parsed = parseFieldValue(raw);
    if (parsed !== undefined) {
      onChange(parsed);
      setSeenValue(parsed);
    }
  };

  return (
    <div className={vstack({ alignItems: "stretch", gap: 1 })}>
      <span className={fieldLabelStyles}>{label}</span>
      <div className={hstack({ gap: 2, justifyContent: "space-between" })}>
        <Button
          label={`Decrease ${label}`}
          onClick={() => onChange(Math.max(0, value - step))}
          size="lg"
          variant="outline"
        >
          <MinusIcon size={18} />
        </Button>
        {fineStep !== undefined && (
          <Button
            label={`Fine decrease ${label}`}
            onClick={() => onChange(Math.max(0, value - fineStep))}
            size="xs"
            variant="outline"
          >
            <MinusIcon size={14} />
          </Button>
        )}
        <input
          aria-label={label}
          className={stepperInputStyles}
          inputMode="decimal"
          onBlur={() => setDraft(String(value))}
          onChange={(event) => edit(event.target.value)}
          value={draft}
        />
        {fineStep !== undefined && (
          <Button
            label={`Fine increase ${label}`}
            onClick={() => onChange(value + fineStep)}
            size="xs"
            variant="outline"
          >
            <PlusIcon size={14} />
          </Button>
        )}
        <Button
          label={`Increase ${label}`}
          onClick={() => onChange(value + step)}
          size="lg"
          variant="outline"
        >
          <PlusIcon size={18} />
        </Button>
      </div>
    </div>
  );
};

type MiniStepperProps = {
  disabled: boolean;
  label: string;
  onChange: (value: number) => void;
  step: number;
  suffix?: string | undefined;
  value: number;
};

/** A compact +/- control for editing an already-logged set inline, sized to sit
 *  quietly above the primary set input rather than compete with it. */
const MiniStepper = ({
  disabled,
  label,
  onChange,
  step,
  suffix,
  value,
}: MiniStepperProps) => (
  <div className={hstack({ gap: 1 })}>
    <Button
      disabled={disabled}
      label={`Decrease ${label}`}
      onClick={() => onChange(Math.max(0, value - step))}
      size="xs"
      variant="outline"
    >
      <MinusIcon size={14} />
    </Button>
    <span className={miniValueStyles}>
      {value}
      {suffix === undefined ? "" : ` ${suffix}`}
    </span>
    <Button
      disabled={disabled}
      label={`Increase ${label}`}
      onClick={() => onChange(value + step)}
      size="xs"
      variant="outline"
    >
      <PlusIcon size={14} />
    </Button>
  </div>
);

/** Parse the stepper field's text into a non-negative number, or `undefined`
 *  while it holds an entry not yet worth committing — empty, a lone sign or
 *  decimal point, or otherwise non-numeric — so those transient keystrokes
 *  don't push a bogus value up as the athlete types. */
const parseFieldValue = (raw: string): number | undefined => {
  const trimmed = raw.trim();
  const parsed = Number(trimmed);
  return trimmed !== "" && Number.isFinite(parsed) && parsed >= 0
    ? parsed
    : undefined;
};

const setCountStyles = css({
  color: "muted",
  fontSize: "sm",
  fontWeight: "medium",
});

const fieldLabelStyles = css({ color: "muted", fontSize: "sm" });

const loggedTitleStyles = css({
  color: "muted",
  fontSize: "xs",
  fontWeight: "medium",
  letterSpacing: "wide",
  textTransform: "uppercase",
});

const loggedRowStyles = css({
  alignItems: "center",
  borderBlockEnd: "1px solid {colors.border}",
  display: "flex",
  gap: 3,
  justifyContent: "space-between",
  paddingBlockEnd: 2,
});

const loggedRowLabelStyles = css({
  color: "textTertiary",
  fontSize: "sm",
  fontWeight: "medium",
});

const miniValueStyles = css({
  fontFamily: "mono",
  fontSize: "sm",
  fontVariantNumeric: "tabular-nums",
  fontWeight: "medium",
  minInlineSize: 12,
  textAlign: "center",
});

// The one glowing element in the product: the number under your thumb mid-set,
// read at arm's length, and editable in place so an exact load can be typed.
// `shadows.glow` appears here and nowhere else.
const stepperInputStyles = css({
  backgroundColor: "transparent",
  borderStyle: "none",
  color: "accent",
  flexGrow: 1,
  fontFamily: "condensed",
  fontSize: "5xl",
  fontVariantNumeric: "tabular-nums",
  fontWeight: "bold",
  inlineSize: "100%",
  letterSpacing: "tight",
  lineHeight: "condensed",
  minInlineSize: 0,
  outlineStyle: "none",
  padding: 0,
  textAlign: "center",
  textShadow: "glow",
});

// Fills the viewport-height work column below `lg` (see WorkoutScreenLayout) so
// the action bar's `margin-block-start: auto` can carry it to the bottom of the
// screen; at `lg` the column is content-height and the bar sits inline.
const rootStyles = css({
  alignItems: "stretch",
  display: "flex",
  flexDirection: "column",
  flexGrow: 1,
  gap: 3,
});
