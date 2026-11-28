import { Effect } from "effect"
import { buildFailures, checkSentence, type ReelChecks } from "../shared/reel-checks.ts"
import { badRequest } from "./api-error.ts"
import { partsOf, secondsOf } from "./media-commands.ts"
import { buildReel } from "./reel.ts"
import { readChecks } from "./reel-checks.ts"
import { sourceNames } from "./reuse.ts"
import { readCutAndMontage, readEdits } from "./timeline-files.ts"
import { readApps } from "./task-choices.ts"

export const checkedCut = Effect.fnUntraced(function*(dir: string) {
  const names = yield* sourceNames(dir)
  const edits = yield* readEdits(dir)
  const { cut, montage } = yield* readCutAndMontage(dir, names, edits)
  const apps = yield* readApps(dir)
  const checks = yield* readChecks(dir, cut, montage, secondsOf(partsOf(cut.clips)), apps)
  return { cut, apps, checks }
})

export const buildProblem = (checks: ReelChecks): string | undefined => {
  if (checks.length.seconds === 0) return "В монтаже нет ни одного блока. Сначала соберите блоки."
  const failed = buildFailures(checks)[0]
  return failed === undefined ? undefined : checkSentence(failed)
}

export const checkedBuild = Effect.fnUntraced(function*(dir: string, onDone: (share: number) => Effect.Effect<void>) {
  const { cut, apps, checks } = yield* checkedCut(dir)
  const problem = buildProblem(checks)
  if (problem !== undefined) return yield* badRequest(problem)
  yield* buildReel(dir, cut, apps, checks, onDone)
})
