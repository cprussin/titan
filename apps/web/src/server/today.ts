import { getAthleteState } from "@titan/db/athlete-state";
import type { Db } from "@titan/db/client";
import { getProgramVersion } from "@titan/db/program-versions";
import { listCompletedWorkoutDates } from "@titan/db/workout-sessions";
import type { ProgramVersion, SessionTemplate } from "@titan/domain/program";
import type { ExerciseResult } from "@titan/domain/result";
import type { ResolvedSession } from "@titan/program-engine/resolve-session";
import { resolveSession } from "@titan/program-engine/resolve-session";
import type { ProgramPosition } from "@titan/program-engine/schedule";
import { resolvePosition } from "@titan/program-engine/schedule";
import { isoDayOfWeek } from "../date";
import { athleteAbsoluteWeek } from "./athlete-absolute-week";
import { buildSlotHistory, historyLookup } from "./slot-history";

/** What the athlete faces on a given day: a resolved workout, a rest day, or a
 *  signal that no active program is placed. A preview only — nothing is
 *  persisted until the workout is started. */
export type Today =
  | {
      dayOfWeek: number;
      kind: "workout";
      position: ProgramPosition;
      programVersion: ProgramVersion;
      resolved: ResolvedSession;
      scheduledDate: string;
      template: SessionTemplate;
    }
  | { kind: "rest" }
  | { kind: "no-program" };

/**
 * Resolve the athlete's day — `scheduledDate` is today — from the program week
 * their training history puts them in, and that history. Pure of side effects
 * beyond reads; the resolution itself is deterministic (see the program
 * engine).
 *
 * @param alternativeId - The alternative the athlete chose for the day, on a
 *   session that offers a choice. Absent resolves the first one, so a preview
 *   still reads as a concrete plan.
 */
export const resolveToday = (
  db: Db,
  userId: string,
  scheduledDate: string,
  alternativeId?: string,
): Promise<Today> =>
  resolveDay(db, userId, scheduledDate, scheduledDate, alternativeId);

/**
 * Resolve any day as seen from `today`: the program week its calendar week was
 * (or will be) trained at, per the athlete's history. Filling in a missed past
 * day resolves it this way, so it gets the session the dashboard showed for it.
 */
export const resolveDay = async (
  db: Db,
  userId: string,
  today: string,
  scheduledDate: string,
  alternativeId?: string,
): Promise<Today> => {
  const [state, completedDates] = await Promise.all([
    getAthleteState(db, userId),
    listCompletedWorkoutDates(db, userId),
  ]);
  return state === undefined
    ? { kind: "no-program" }
    : resolveScheduledDay(
        db,
        userId,
        athleteAbsoluteWeek(state, completedDates, today, scheduledDate),
        scheduledDate,
        alternativeId,
      );
};

/**
 * Resolve a day at an explicit absolute training week, rather than the athlete's
 * current one. The week picker uses this to preview a day of another week: the
 * same weekday in a different calendar week maps to a shifted absolute week, so
 * its projection reflects where the program will be then.
 */
export const resolveScheduledDay = async (
  db: Db,
  userId: string,
  absoluteWeek: number,
  scheduledDate: string,
  alternativeId?: string,
): Promise<Today> => {
  const state = await getAthleteState(db, userId);
  if (state === undefined) {
    return { kind: "no-program" };
  } else {
    const programVersion = await getProgramVersion(db, state.programVersionId);
    return programVersion === undefined
      ? { kind: "no-program" }
      : resolveForVersion(
          db,
          userId,
          programVersion,
          absoluteWeek,
          scheduledDate,
          alternativeId,
        );
  }
};

const resolveForVersion = async (
  db: Db,
  userId: string,
  programVersion: ProgramVersion,
  absoluteWeek: number,
  scheduledDate: string,
  alternativeId: string | undefined,
): Promise<Today> =>
  planDay(
    programVersion,
    absoluteWeek,
    scheduledDate,
    historyLookup(await buildSlotHistory(db, userId)),
    alternativeId,
  );

/**
 * Resolve a day of `programVersion` at `absoluteWeek` against the athlete's
 * per-slot history. Pure: every read is already done, so the offline plan can
 * resolve a run of days from one set of rows.
 */
export const planDay = (
  programVersion: ProgramVersion,
  absoluteWeek: number,
  scheduledDate: string,
  historyBySlot: (slotId: string) => readonly ExerciseResult[],
  alternativeId: string | undefined,
): Today => {
  const dayOfWeek = isoDayOfWeek(scheduledDate);
  const position = resolvePosition(programVersion, absoluteWeek, dayOfWeek);
  if (position === undefined || position.sessionTemplateId === undefined) {
    return position === undefined ? { kind: "no-program" } : { kind: "rest" };
  } else {
    const template = programVersion.sessionTemplates.find(
      (entry) => entry.id === position.sessionTemplateId,
    );
    if (template === undefined) {
      throw new Error(
        `session template ${position.sessionTemplateId} missing from program version ${programVersion.id}`,
      );
    } else {
      const resolved = resolveSession({
        alternativeId,
        historyBySlot,
        isDeloadWeek: position.isDeloadWeek,
        isFirstWeekBack: position.isFirstWeekBack,
        template,
        weekInBlock: position.weekInBlock,
      });
      return {
        dayOfWeek,
        kind: "workout",
        position,
        programVersion,
        resolved,
        scheduledDate,
        template,
      };
    }
  }
};
