import type { Db } from "@titan/db/client";
import { getProgramVersion } from "@titan/db/program-versions";
import type { WorkoutSession } from "@titan/domain/workout-session";
import { slotLoading } from "@titan/program-engine/adapt-slot";
import type { NextAdaptation } from "@titan/program-engine/next-adaptations";
import { projectNextAdaptations } from "@titan/program-engine/next-adaptations";
import { nextTraining } from "@titan/program-engine/next-training";
import { blockStartWeek } from "./active-block";
import { buildSlotHistory, historyLookup } from "./slot-history";
import { templateSlotsById } from "./template-slots";

/** The loading of a slot the program doesn't train again: no deload bears on it,
 *  so its plain progression is what a rerun of the program would build on. */
const PROGRAM_END = { isDeloadWeek: false, isFirstWeekBack: false };

/**
 * What the engine will do to each exercise the next time it's trained, computed
 * from every result through `session`. `session` must be completed and
 * persisted so its results are already part of the athlete's history; the
 * projection then adapts each trained slot to that updated history and to the
 * week it comes round in — a deload, the week after one, or neither. Empty when
 * the program version or template behind the session can no longer be found.
 */
export const nextSessionAdaptations = async (
  db: Db,
  session: WorkoutSession,
): Promise<readonly NextAdaptation[]> => {
  const programVersion = await getProgramVersion(db, session.programVersionId);
  // A missing version means the program is no longer placed — nothing to
  // project, matching how the day resolver treats an unresolved version.
  if (programVersion === undefined) {
    return [];
  } else {
    const template = programVersion.sessionTemplates.find(
      (entry) => entry.id === session.sessionTemplateId,
    );
    // A version that exists but lacks the session's own template is a data
    // integrity violation, not a benign empty state — surface it.
    if (template === undefined) {
      throw new Error(
        `session template ${session.sessionTemplateId} missing from program version ${programVersion.id}`,
      );
    } else {
      const slotsById = templateSlotsById(template);
      const slots = session.prescribedExercises.flatMap((exercise) => {
        const slot = slotsById.get(exercise.slotId);
        return slot === undefined ? [] : [slot];
      });
      const history = await buildSlotHistory(db, session.userId);
      const absoluteWeek =
        blockStartWeek(programVersion, session.blockId) +
        session.weekNumber -
        1;
      return projectNextAdaptations(slots, historyLookup(history), (slotId) => {
        const next = nextTraining(
          programVersion,
          absoluteWeek,
          session.dayOfWeek,
          slotId,
        );
        return next === undefined
          ? PROGRAM_END
          : slotLoading(next.position, next.template, slotId);
      });
    }
  }
};
