import { CLASS_ORDER, classSortIndex } from "@nkps/shared/lib/constants";
import type { ExamClassLevel } from "@nkps/shared/types";

type ClassName = (typeof CLASS_ORDER)[number];

/** First and last class of each exam level, matching the Exam Types screen. */
const LEVEL_RANGE: Record<
  Exclude<ExamClassLevel, "all">,
  readonly [ClassName, ClassName]
> = {
  nursery_ukg: ["Nursery", "UKG"],
  i_v: ["I", "V"],
  vi_viii: ["VI", "VIII"],
  ix_x: ["IX", "X"],
  xi_xii: ["XI", "XII"],
};

/**
 * Whether an exam scoped to `level` is sat by `className`. A class name outside
 * CLASS_ORDER has no level, so every exam is offered rather than none.
 */
export function examAppliesToClass(
  level: ExamClassLevel,
  className: string
): boolean {
  if (level === "all") return true;
  const index = classSortIndex(className);
  if (index >= CLASS_ORDER.length) return true;
  const [first, last] = LEVEL_RANGE[level];
  return index >= classSortIndex(first) && index <= classSortIndex(last);
}

/** "I–V", for telling apart the exams a school names the same at every level. */
export function examLevelLabel(level: ExamClassLevel): string {
  return level === "all" ? "All classes" : LEVEL_RANGE[level].join("–");
}
