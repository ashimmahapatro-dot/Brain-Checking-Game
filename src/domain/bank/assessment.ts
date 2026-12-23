// Builds the three parallel assessment forms (PLAN.md §7) at bank-build time.
// Each form has the same 50 slots, one per (category, level), and every slot
// uses the same template (so the same subtype) in all three forms, filled by
// different generated puzzles. All items pass independent validation.
import { generatePuzzle, TEMPLATES } from '@/domain/puzzles/engine';
import type { Template } from '@/domain/puzzles/draft';
import { CATEGORY_IDS, LEVELS, type CategoryId, type Level, type Puzzle } from '@/domain/types';
import { FORMS, type AssessmentForms, type FormId } from '@/domain/assessment';

type AssessmentSlot = AssessmentForms['slots'][number];

/** Pick one template per level for a category, spreading subtypes across levels. */
function chooseTemplates(category: CategoryId): Map<Level, Template> {
  const templates = [...TEMPLATES[category]].sort((a, b) => (a.id < b.id ? -1 : 1));
  const usedSubtypes = new Set<string>();
  const usedTemplates = new Set<string>();
  const out = new Map<Level, Template>();
  for (const level of LEVELS) {
    const fits = templates.filter((t) => t.levels.includes(level));
    const pick =
      fits.find((t) => !usedSubtypes.has(t.subtype)) ?? fits.find((t) => !usedTemplates.has(t.id)) ?? fits[0];
    if (!pick) throw new Error(`${category}: no template supports level ${level}`);
    out.set(level, pick);
    usedSubtypes.add(pick.subtype);
    usedTemplates.add(pick.id);
  }
  return out;
}

const rotate = <T,>(xs: readonly T[], k: number): T[] => [...xs.slice(k), ...xs.slice(0, k)];

export function buildAssessmentForms(): { forms: AssessmentForms; failures: string[] } {
  const slots: AssessmentSlot[] = [];
  const items: Record<FormId, Puzzle[]> = { A: [], B: [], C: [] };
  const failures: string[] = [];
  for (const category of CATEGORY_IDS) {
    const chosen = chooseTemplates(category);
    for (const level of LEVELS) {
      const t = chosen.get(level)!;
      slots.push({ category, level, template: t.id, subtype: t.subtype });
      const seen = new Set<string>();
      let made = 0;
      for (let seed = 1000; seed < 1060 && made < FORMS.length; seed++) {
        const { puzzle } = generatePuzzle(t, level, seed);
        if (!puzzle) continue;
        // Distinct content: the same question text can carry different figures or grids.
        const key = JSON.stringify([puzzle.question, puzzle.data, puzzle.options]);
        if (seen.has(key)) continue;
        seen.add(key);
        const form = FORMS[made]!;
        items[form].push({ ...puzzle, id: `assess-${form}-${category}-L${level}`, validationStatus: 'validated' });
        made++;
      }
      if (made < FORMS.length) failures.push(`${category} L${level} (${t.id}): only ${made} distinct items`);
    }
  }
  const order: Record<FormId, CategoryId[]> = { A: [...CATEGORY_IDS], B: rotate(CATEGORY_IDS, 3), C: rotate(CATEGORY_IDS, 7) };
  return { forms: { format: 'brainforge-assessment', version: 1, slots, order, items }, failures };
}
