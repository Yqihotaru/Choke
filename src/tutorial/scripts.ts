import raw from "./script.json"
import {
  TUTORIAL_STEPS,
  type TutorialPlayableStep,
  type TutorialScript,
} from "./types"

/** 顺序由共享教程定义决定，台本只负责引导内容和交互。 */
export const TUTORIAL_STEP_ORDER = TUTORIAL_STEPS.filter(
  (step) => step !== "idle" && step !== "done"
)

const scripts: Record<TutorialPlayableStep, unknown> = raw.scripts
export const TUTORIAL_SCRIPTS = scripts as Record<
  TutorialPlayableStep,
  TutorialScript
>
export const TUTORIAL_CHARACTER = raw.character
