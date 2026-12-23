import type {
  ExerciseSlot,
  ProgramVersion,
  SessionTemplate,
} from "@titan/domain/program";
import type { ProgramPosition } from "./schedule";
import { resolvePosition } from "./schedule";
import { selectVariant } from "./variant";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

/** A scheduled day and the session it trains. */
export type ScheduledTraining = {
  position: ProgramPosition;
  template: SessionTemplate;
};

/**
 * The next scheduled day after `dayOfWeek` of `absoluteWeek` that trains
 * `slotId`, skipping the weeks whose rotation leaves the slot out. `undefined`
 * when the program ends before the slot comes round again.
 */
export const nextTraining = (
  programVersion: ProgramVersion,
  absoluteWeek: number,
  dayOfWeek: number,
  slotId: string,
): ScheduledTraining | undefined => {
  const totalWeeks = programVersion.blocks.reduce(
    (weeks, block) => weeks + block.durationWeeks,
    0,
  );
  return Array.from(
    { length: totalWeeks - absoluteWeek + 1 },
    (_, offset) => absoluteWeek + offset,
  )
    .flatMap((week) =>
      WEEKDAYS.filter((day) => week > absoluteWeek || day > dayOfWeek).flatMap(
        (day) => scheduledTraining(programVersion, week, day),
      ),
    )
    .find((training) =>
      scheduledSlots(training).some((slot) => slot.id === slotId),
    );
};

/** The training scheduled on a day, or none on a rest day. */
const scheduledTraining = (
  programVersion: ProgramVersion,
  week: number,
  day: number,
): readonly ScheduledTraining[] => {
  const position = resolvePosition(programVersion, week, day);
  return position === undefined
    ? []
    : programVersion.sessionTemplates
        .filter((template) => template.id === position.sessionTemplateId)
        .map((template) => ({ position, template }));
};

/** Every slot the day's session could train: the week's rotation, or all the
 *  alternatives of a session that leaves the choice to the athlete. */
const scheduledSlots = ({
  position,
  template,
}: ScheduledTraining): readonly ExerciseSlot[] =>
  template.alternatives?.flatMap((alternative) => alternative.slots) ??
  selectVariant(template, position.weekInBlock).slots;
