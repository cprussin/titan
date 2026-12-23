import type { ExerciseSlot, ProgramVersion } from "@titan/domain/program";
import type { ProgramPosition } from "./schedule";
import { resolvePosition } from "./schedule";
import { selectVariant } from "./variant";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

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
): ProgramPosition | undefined => {
  const totalWeeks = programVersion.blocks.reduce(
    (weeks, block) => weeks + block.durationWeeks,
    0,
  );
  return Array.from(
    { length: totalWeeks - absoluteWeek + 1 },
    (_, offset) => absoluteWeek + offset,
  )
    .flatMap((week) =>
      WEEKDAYS.filter((day) => week > absoluteWeek || day > dayOfWeek).map(
        (day) => resolvePosition(programVersion, week, day),
      ),
    )
    .find(
      (position) =>
        position !== undefined &&
        scheduledSlots(programVersion, position).some(
          (slot) => slot.id === slotId,
        ),
    );
};

/** Every slot the position's session could train: the week's rotation, or all
 *  the alternatives of a session that leaves the choice to the athlete. */
const scheduledSlots = (
  programVersion: ProgramVersion,
  { sessionTemplateId, weekInBlock }: ProgramPosition,
): readonly ExerciseSlot[] =>
  programVersion.sessionTemplates
    .filter((template) => template.id === sessionTemplateId)
    .flatMap(
      (template) =>
        template.alternatives?.flatMap((alternative) => alternative.slots) ??
        selectVariant(template, weekInBlock).slots,
    );
