import { Prescription } from "@titan/domain/prescription";
import type { ExerciseSlot } from "@titan/domain/program";
import { ProgressionPolicy } from "@titan/domain/progression-policy";

/**
 * The plank every Athletic Health Foundation block shares. Unweighted, it builds
 * from 60s to 120s in 10s steps. Once weighted, each increase resets the hold to
 * 100s and rebuilds it in 5s steps with three minutes' rest, so the weight never
 * climbs on repeated sets to failure.
 */
export const plankSlot = (sets: number): ExerciseSlot => ({
  base: Prescription.TimedHold({ holdSec: 60, sets, unit: "kg" }),
  exerciseId: "plank",
  generateWarmup: false,
  id: "ahf-plank",
  progression: ProgressionPolicy.TimedHold({
    addWeightAfterSec: 120,
    holdIncrementSec: 10,
    sets,
    startSec: 60,
    weighted: { holdIncrementSec: 5, restSec: 180, startSec: 100 },
  }),
  role: "accessory",
});
