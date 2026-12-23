// Critical-thinking generators: decisions under constraints, scheduling, reading
// data, applying rules, isolating causes, judging claims, routes, budgets,
// overlapping groups and data sufficiency.
import type { Level } from '@/domain/types';
import { makeOptions, retry, step, TIME_BY_LEVEL, type PuzzleDraft, type Template } from './draft';
import {
  renderClaim,
  renderConstraint,
  renderRule,
  renderTable,
  SUFFICIENCY_OPTIONS,
  type Claim,
  type Constraint,
  type CriticalSpec,
  type Item,
  type Rule,
  type Table,
} from './formats/critical';
import type { Rng } from './rng';

const CAT = 'critical' as const;
const LETTERS = 'ABCDEF'.split('');
const PEOPLE = ['Asha', 'Ben', 'Chen', 'Dara', 'Eli', 'Farah', 'Gita'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr'];
const PRODUCTS = ['Tea', 'Coffee', 'Juice', 'Soup'];

function numOpts(rng: Rng, ans: number, extra: number[] = [], n = 4): string[] {
  const near = [ans + 1, ans - 1, ans + 2, ans - 2, ans + 5, ans - 5];
  return makeOptions(rng, String(ans), [...extra, ...rng.shuffle(near)].filter((x) => x >= 0).map(String), n);
}
function draft(level: Level, template: string, question: string, spec: CriticalSpec, answer: string, options: string[], method: string, steps: string[]): PuzzleDraft {
  return {
    category: CAT,
    subtype: `ct-${spec.kind}`,
    template,
    difficulty: level,
    question,
    options,
    correctAnswer: answer,
    explanation: [...steps.map((s) => step(s)), step(`So the answer is: ${answer}.`, { kind: 'critical-solve', input: { spec, options }, expected: answer })],
    solvingMethod: method,
    estimatedDifficulty: level,
    timeLimit: TIME_BY_LEVEL[level] + 30,
    data: spec,
  };
}
const uniqueMax = (xs: number[]) => {
  const m = Math.max(...xs);
  return xs.filter((x) => x === m).length === 1 ? xs.indexOf(m) : -1;
};

// ---------- decisions ----------
type DecQ = 'filter-max' | 'filter-min' | 'weighted' | 'dominated';
function decisionTemplate(q: DecQ): Template {
  const levels: Record<DecQ, Level[]> = { 'filter-max': [1, 2, 3], 'filter-min': [2, 3, 4], weighted: [3, 4, 5], dominated: [4, 5] };
  return {
    id: `decision-${q}`,
    category: CAT,
    subtype: 'ct-decision',
    levels: levels[q],
    generate(rng, level) {
      const n = level <= 2 ? 4 : 5;
      const names = LETTERS.slice(0, n).map((l) => `Laptop ${l}`);
      if (q === 'weighted' || q === 'dominated') {
        const crit = ['quality', 'price score', 'battery score'];
        const items: Item[] = names.map((name) => ({ name, attrs: Object.fromEntries(crit.map((c) => [c, rng.int(1, 9)])) }));
        if (q === 'weighted') {
          const weights = Object.fromEntries(crit.map((c) => [c, rng.int(1, 4)]));
          const scores = items.map((it) => crit.reduce((s, c) => s + it.attrs[c]! * weights[c]!, 0));
          const best = uniqueMax(scores);
          if (best < 0) retry('tie');
          // the plain (unweighted) favourite should differ, so weighting matters
          const plain = items.map((it) => crit.reduce((s, c) => s + it.attrs[c]!, 0));
          if (level >= 4 && uniqueMax(plain) === best) retry('weights make no difference');
          const spec: CriticalSpec = { kind: 'decision', items, rule: { q: 'weighted', weights } };
          return draft(level, 'decision-weighted', `Each laptop is scored 1–9 on ${crit.join(', ')}. The weights are ${crit.map((c) => `${c} ×${weights[c]}`).join(', ')}. Which laptop has the highest weighted total? ${items.map((it) => `${it.name}: ${crit.map((c) => it.attrs[c]).join('/')}`).join('; ')}`, spec, names[best]!, names, 'Multiply each score by its weight and add; compare totals rather than eyeballing single scores.', [`Weighted totals: ${items.map((it, i) => `${it.name} ${scores[i]}`).join(', ')}.`]);
        }
        const dominatedBy = (i: number) => items.some((o, j) => j !== i && crit.every((c) => o.attrs[c]! >= items[i]!.attrs[c]!) && crit.some((c) => o.attrs[c]! > items[i]!.attrs[c]!));
        const dom = items.map((_, i) => dominatedBy(i));
        if (dom.filter(Boolean).length !== 1) retry('need exactly one dominated option');
        const idx = dom.indexOf(true);
        const spec: CriticalSpec = { kind: 'decision', items, rule: { q: 'dominated' } };
        return draft(level, 'decision-dominated', `Higher scores are better on every criterion (${crit.join(', ')}). Which laptop should never be chosen, because another laptop is at least as good on every criterion and better on at least one? ${items.map((it) => `${it.name}: ${crit.map((c) => it.attrs[c]).join('/')}`).join('; ')}`, spec, names[idx]!, names, 'Compare options in pairs; an option that loses or ties on every criterion to one other option is dominated.', []);
      }
      const items: Item[] = names.map((name) => ({ name, attrs: { price: rng.int(30, 90) * 1000, weight: rng.int(10, 30) / 10, rating: rng.int(30, 50) / 10 } }));
      if (q === 'filter-max') {
        const maxPrice = rng.int(50, 75) * 1000;
        const maxWeight = rng.int(15, 25) / 10;
        const ok = items.map((it) => it.attrs.price! <= maxPrice && it.attrs.weight! <= maxWeight);
        if (ok.filter(Boolean).length < 2) retry('too few feasible');
        const ratings = items.map((it, i) => (ok[i] ? it.attrs.rating! : -1));
        const best = uniqueMax(ratings);
        if (best < 0) retry('tie');
        if (!items.some((it, i) => !ok[i] && it.attrs.rating! > items[best]!.attrs.rating!)) retry('no tempting trap');
        const spec: CriticalSpec = { kind: 'decision', items, rule: { q: 'filter-best', need: [{ attr: 'price', op: 'at-most', value: maxPrice }, { attr: 'weight', op: 'at-most', value: maxWeight }], goal: { attr: 'rating', best: 'highest' } } };
        return draft(level, 'decision-filter-max', `You need a laptop costing at most ₹${maxPrice} and weighing at most ${maxWeight} kg. Among those, you want the highest rating. Which do you choose? ${items.map((it) => `${it.name}: ₹${it.attrs.price}, ${it.attrs.weight} kg, rated ${it.attrs.rating}`).join('; ')}`, spec, names[best]!, names, 'First remove every option that breaks a hard limit; only then compare on the goal.', [`Within both limits: ${items.filter((_, i) => ok[i]).map((it) => it.name).join(', ')}.`]);
      }
      const minRating = rng.int(35, 45) / 10;
      const maxWeight = rng.int(15, 25) / 10;
      const ok = items.map((it) => it.attrs.rating! >= minRating && it.attrs.weight! <= maxWeight);
      if (ok.filter(Boolean).length < 2) retry('too few feasible');
      const prices = items.map((it, i) => (ok[i] ? -it.attrs.price! : -Infinity));
      const best = uniqueMax(prices);
      if (best < 0) retry('tie');
      if (!items.some((it, i) => !ok[i] && it.attrs.price! < items[best]!.attrs.price!)) retry('no tempting trap');
      const spec: CriticalSpec = { kind: 'decision', items, rule: { q: 'filter-best', need: [{ attr: 'rating', op: 'at-least', value: minRating }, { attr: 'weight', op: 'at-most', value: maxWeight }], goal: { attr: 'price', best: 'lowest' } } };
      return draft(level, 'decision-filter-min', `You need a laptop rated at least ${minRating} and weighing at most ${maxWeight} kg, as cheaply as possible. Which do you choose? ${items.map((it) => `${it.name}: ₹${it.attrs.price}, ${it.attrs.weight} kg, rated ${it.attrs.rating}`).join('; ')}`, spec, names[best]!, names, 'Apply both requirements first; the cheapest option overall may not qualify.', [`Meeting both requirements: ${items.filter((_, i) => ok[i]).map((it) => it.name).join(', ')}.`]);
    },
  };
}

const breakEvenTemplate: Template = {
  id: 'break-even',
  category: CAT,
  subtype: 'ct-break-even',
  levels: [2, 3, 4],
  generate(rng, level) {
    const aFixed = rng.int(0, 5) * 100;
    const aPer = rng.int(4, 12) * 10;
    const bFixed = aFixed + rng.int(3, 15) * 100;
    const bPer = aPer - rng.int(1, 3) * 10;
    if (bPer <= 0) retry('free plan');
    let n = 1;
    while (bFixed + bPer * n >= aFixed + aPer * n) n++;
    if (n < 3) retry('too quick');
    const spec: CriticalSpec = { kind: 'break-even', a: { fixed: aFixed, per: aPer }, b: { fixed: bFixed, per: bPer } };
    const exact = (bFixed - aFixed) / (aPer - bPer);
    return draft(level, 'break-even', `Gym A charges a ₹${aFixed} joining fee plus ₹${aPer} per visit. Gym B charges ₹${bFixed} to join plus ₹${bPer} per visit. What is the smallest number of visits for which Gym B is cheaper?`, spec, String(n), numOpts(rng, n, [Math.floor(exact)]), 'B saves the per-visit difference each time; divide the extra joining fee by that saving, then make sure B is strictly cheaper.', [`B costs ₹${bFixed - aFixed} more to join but saves ₹${aPer - bPer} per visit.`, `${bFixed - aFixed} ÷ ${aPer - bPer} = ${Math.round(exact * 100) / 100}, so B becomes strictly cheaper at ${n} visits.`]);
  },
};

// ---------- scheduling ----------
function scheduleTemplate(q: 'total' | 'earliest-start'): Template {
  return {
    id: `schedule-${q}`,
    category: CAT,
    subtype: 'ct-schedule',
    levels: q === 'total' ? [2, 3, 4, 5] : [3, 4, 5],
    generate(rng, level) {
      const n = level + 2;
      const names = LETTERS.slice(0, n);
      const tasks = names.map((name, i) => ({
        name,
        dur: rng.int(1, 6),
        after: i === 0 ? [] : rng.sample(names.slice(0, i), rng.int(i === 1 ? 1 : 0, Math.min(2, i))),
      }));
      const finish: Record<string, number> = {};
      const fin = (name: string): number => {
        if (finish[name] !== undefined) return finish[name]!;
        const t = tasks.find((x) => x.name === name)!;
        const start = Math.max(0, ...t.after.map(fin));
        return (finish[name] = start + t.dur);
      };
      const total = Math.max(...names.map(fin));
      const sum = tasks.reduce((s, t) => s + t.dur, 0);
      const desc = tasks.map((t) => `${t.name} takes ${t.dur} day${t.dur > 1 ? 's' : ''}${t.after.length ? ` and needs ${t.after.join(' and ')} finished first` : ''}`).join('; ');
      if (q === 'total') {
        if (total === sum) retry('nothing runs in parallel');
        const spec: CriticalSpec = { kind: 'schedule', tasks, q: { q: 'total' } };
        return draft(level, 'schedule-total', `Tasks can run at the same time unless one must wait for another. ${desc}. What is the shortest time to finish everything, in days?`, spec, String(total), numOpts(rng, total, [sum]), 'Find the longest chain of tasks that must happen one after another (the critical path).', [`Earliest finish times: ${names.map((x) => `${x} ${fin(x)}`).join(', ')}.`]);
      }
      const target = rng.pick(tasks.filter((t) => t.after.length > 0));
      const start = Math.max(...target.after.map(fin));
      const spec: CriticalSpec = { kind: 'schedule', tasks, q: { q: 'earliest-start', task: target.name } };
      return draft(level, 'schedule-earliest-start', `Tasks can run at the same time unless one must wait for another. ${desc}. Starting at day 0, what is the earliest day task ${target.name} can start?`, spec, String(start), numOpts(rng, start, [target.after.reduce((s, a) => s + tasks.find((t) => t.name === a)!.dur, 0)]), 'A task can start only when ALL its prerequisites are finished: take the latest of their finish times.', [`Its prerequisites finish at: ${target.after.map((a) => `${a} day ${fin(a)}`).join(', ')}.`]);
    },
  };
}

const deadlinesTemplate: Template = {
  id: 'deadlines',
  category: CAT,
  subtype: 'ct-deadlines',
  levels: [3, 4, 5],
  generate(rng, level) {
    const names = LETTERS.slice(0, 4);
    const jobs = names.map((name) => ({ name, dur: rng.int(1, 5), due: 0 }));
    const total = jobs.reduce((s, j) => s + j.dur, 0);
    for (const j of jobs) j.due = rng.int(j.dur, total);
    const perms: string[][] = [];
    const rec = (pre: string[]) => (pre.length === 4 ? perms.push(pre) : names.filter((x) => !pre.includes(x)).forEach((x) => rec([...pre, x])));
    rec([]);
    const feasible = (o: string[]) => {
      let t = 0;
      return o.every((x) => {
        const j = jobs.find((y) => y.name === x)!;
        t += j.dur;
        return t <= j.due;
      });
    };
    const good = perms.filter(feasible);
    if (good.length === 0 || good.length > (level >= 5 ? 1 : 3)) retry('wrong number of feasible orders');
    const bad = perms.filter((o) => !feasible(o));
    const chosen = rng.pick(good);
    const opts = rng.shuffle([chosen, ...rng.sample(bad, 3)]);
    const labels = opts.map((o) => o.join(' → '));
    const spec: CriticalSpec = { kind: 'deadlines', jobs, orders: Object.fromEntries(labels.map((l, i) => [l, opts[i]!])) };
    return draft(level, 'deadlines', `One machine does these jobs one at a time, starting at hour 0. ${jobs.map((j) => `${j.name} takes ${j.dur} h, due by hour ${j.due}`).join('; ')}. Which order finishes every job on time?`, spec, chosen.join(' → '), labels, 'Simulate each order and track the running clock; an order fails at the first late job. Doing the earliest deadline first is a good first guess.', []);
  },
};

// ---------- tables ----------
function makeTable(rng: Rng, rows: number, cols: number, lo = 10, hi = 60): Table {
  return { rows: PRODUCTS.slice(0, rows), cols: MONTHS.slice(0, cols), values: [...Array(rows)].map(() => [...Array(cols)].map(() => rng.int(lo, hi))) };
}
type TableQ = 'max-change' | 'share' | 'consistent' | 'average-max';
function tableTemplate(q: TableQ): Template {
  const levels: Record<TableQ, Level[]> = { 'max-change': [2, 3, 4], share: [3, 4, 5], consistent: [1, 2, 3], 'average-max': [2, 3, 4] };
  return {
    id: `table-${q}`,
    category: CAT,
    subtype: 'ct-table',
    levels: levels[q],
    generate(rng, level) {
      const rows = level >= 3 ? 4 : 3;
      const cols = level >= 4 ? 4 : 3;
      const table = makeTable(rng, rows, cols);
      const intro = `Monthly sales (units): ${renderTable(table)}.`;
      if (q === 'max-change') {
        const ch = table.values.map((v) => v[cols - 1]! - v[0]!);
        const best = uniqueMax(ch);
        if (best < 0) retry('tie');
        const spec: CriticalSpec = { kind: 'table', table, q: { q: 'max-change' } };
        return draft(level, 'table-max-change', `${intro} Which product's sales grew the most from ${table.cols[0]} to ${table.cols[cols - 1]}?`, spec, table.rows[best]!, [...table.rows], 'Compare last month minus first month for each product, not the largest final value.', [`Changes: ${table.rows.map((r, i) => `${r} ${ch[i]! > 0 ? '+' : ''}${ch[i]}`).join(', ')}.`]);
      }
      if (q === 'share') {
        // make the grand total 200 or 400 so shares are whole percentages
        const target = rng.pick([200, 400]);
        const flat = table.values.flat();
        const scale = target / flat.reduce((a, b) => a + b, 0);
        const scaled = flat.map((x) => Math.max(1, Math.round(x * scale)));
        scaled[scaled.length - 1]! += target - scaled.reduce((a, b) => a + b, 0);
        if (scaled[scaled.length - 1]! < 1) retry('scaling failed');
        table.values = [...Array(rows)].map((_, r) => scaled.slice(r * cols, r * cols + cols));
        const row = rng.int(0, rows - 1);
        const rowSum = table.values[row]!.reduce((a, b) => a + b, 0);
        const pct = (rowSum * 100) / target;
        if (!Number.isInteger(pct)) retry('not whole');
        const spec: CriticalSpec = { kind: 'table', table, q: { q: 'share', row: table.rows[row]! } };
        return draft(level, 'table-share', `Monthly sales (units): ${renderTable(table)}. What percentage of all units sold were ${table.rows[row]}?`, spec, String(pct), numOpts(rng, pct, [Math.round(rowSum / cols)]), 'Add the product row and the whole table, then divide.', [`${table.rows[row]} sold ${rowSum} of ${target} units.`]);
      }
      if (q === 'consistent') {
        const min = rng.int(20, 35);
        const every = table.values.map((v) => v.every((x) => x > min));
        if (every.filter(Boolean).length !== 1) retry('need exactly one consistent product');
        const spec: CriticalSpec = { kind: 'table', table, q: { q: 'consistent', min } };
        return draft(level, 'table-consistent', `${intro} Which product sold more than ${min} units in every month?`, spec, table.rows[every.indexOf(true)]!, [...table.rows], 'Check every month for each product; one low month rules it out.', []);
      }
      const sums = table.values.map((v) => v.reduce((a, b) => a + b, 0));
      const best = uniqueMax(sums);
      if (best < 0) retry('tie');
      const peak = table.values.map((v) => Math.max(...v));
      if (uniqueMax(peak) === best) retry('the single highest month gives it away');
      const spec: CriticalSpec = { kind: 'table', table, q: { q: 'average-max' } };
      return draft(level, 'table-average-max', `${intro} Which product had the highest average monthly sales?`, spec, table.rows[best]!, [...table.rows], 'With the same number of months for each product, the highest total gives the highest average.', [`Totals: ${table.rows.map((r, i) => `${r} ${sums[i]}`).join(', ')}.`]);
    },
  };
}

// ---------- rules ----------
function ruleFor(rng: Rng, level: Level): Rule {
  const A = rng.pick([18, 21, 25, 60]);
  const S = rng.pick([500, 1000, 2000]);
  const V = rng.pick([5, 10, 12]);
  switch (level) {
    case 1:
    case 2:
      return { op: 'and', args: [{ op: 'ge', attr: 'age', value: A }, { op: 'is', attr: 'member' }] };
    case 3:
      return { op: 'and', args: [{ op: 'or', args: [{ op: 'is', attr: 'member' }, { op: 'ge', attr: 'spent', value: S }] }, { op: 'ge', attr: 'age', value: A }] };
    case 4:
      return { op: 'or', args: [{ op: 'and', args: [{ op: 'not', arg: { op: 'is', attr: 'member' } }, { op: 'ge', attr: 'visits', value: V }] }, { op: 'ge', attr: 'spent', value: S }] };
    case 5:
      return { op: 'and', args: [{ op: 'ge', attr: 'age', value: A }, { op: 'or', args: [{ op: 'is', attr: 'member' }, { op: 'ge', attr: 'visits', value: V }] }, { op: 'not', arg: { op: 'lt', attr: 'spent', value: S } }] };
  }
}
function holdsG(r: Rule, it: Item): boolean {
  if (r.op === 'and') return r.args.every((a) => holdsG(a, it));
  if (r.op === 'or') return r.args.some((a) => holdsG(a, it));
  if (r.op === 'not') return !holdsG(r.arg, it);
  if (r.op === 'is') return it.attrs[r.attr] === 1;
  if (r.op === 'ge') return it.attrs[r.attr]! >= r.value;
  if (r.op === 'lt') return it.attrs[r.attr]! < r.value;
  return false;
}
function eligibilityTemplate(q: 'who' | 'count'): Template {
  return {
    id: `eligibility-${q}`,
    category: CAT,
    subtype: 'ct-eligibility',
    levels: q === 'who' ? [1, 2, 3, 4, 5] : [3, 4, 5],
    generate(rng, level) {
      const rule = ruleFor(rng, level);
      const people: Item[] = PEOPLE.slice(0, q === 'who' ? 4 : 6).map((name) => ({
        name,
        attrs: { age: rng.int(15, 70), member: rng.bool() ? 1 : 0, spent: rng.int(1, 30) * 100, visits: rng.int(1, 20) },
      }));
      const yes = people.filter((p) => holdsG(rule, p));
      if (q === 'who' && yes.length !== 1) retry('need exactly one eligible');
      const desc = people.map((p) => `${p.name}: age ${p.attrs.age}, ${p.attrs.member ? 'member' : 'not a member'}, spent ₹${p.attrs.spent}, ${p.attrs.visits} visit${p.attrs.visits === 1 ? '' : 's'}`).join('; ');
      const spec: CriticalSpec = { kind: 'eligibility', people, rule, q };
      const question = `A reward goes to anyone who ${renderRule(rule)}. ${desc}. ${q === 'who' ? 'Who gets the reward?' : 'How many of them get the reward?'}`;
      return q === 'who'
        ? draft(level, 'eligibility-who', question, spec, yes[0]!.name, people.map((p) => p.name), 'Test each person against every part of the rule; AND needs all parts, OR needs at least one.', [])
        : draft(level, 'eligibility-count', question, spec, String(yes.length), numOpts(rng, yes.length), 'Go through the people one by one and keep a tally.', [`Eligible: ${yes.map((p) => p.name).join(', ') || 'nobody'}.`]);
    },
  };
}

// ---------- causes ----------
const FOODS = ['salad', 'fish', 'rice', 'curry', 'cake', 'juice'];
const diagnoseTemplate: Template = {
  id: 'diagnose',
  category: CAT,
  subtype: 'ct-diagnose',
  levels: [2, 3, 4, 5],
  generate(rng, level) {
    const factors = FOODS.slice(0, level + 2);
    const cases = PEOPLE.slice(0, level + 2).map((name) => ({ name, present: rng.sample(factors, rng.int(1, factors.length - 1)).sort(), affected: rng.bool() }));
    if (!cases.some((c) => c.affected) || cases.every((c) => c.affected)) retry('need both outcomes');
    const fits = factors.filter((f) => cases.every((c) => c.present.includes(f) === c.affected));
    if (fits.length !== 1) retry('need exactly one consistent cause');
    const spec: CriticalSpec = { kind: 'diagnose', factors, cases };
    return draft(level, 'diagnose', `After a lunch, some people felt ill. ${cases.map((c) => `${c.name} ate ${c.present.join(', ')} and ${c.affected ? 'was ill' : 'was fine'}`).join('; ')}. Assuming one food caused it, which one?`, spec, fits[0]!, factors, 'The cause must appear in every ill case and be missing from every fine case.', []);
  },
};

// ---------- claims ----------
const claimTemplate: Template = {
  id: 'claim',
  category: CAT,
  subtype: 'ct-claim',
  levels: [3, 4, 5],
  generate(rng, level) {
    const table = makeTable(rng, 3, level >= 4 ? 4 : 3);
    const v = (r: string) => table.values[table.rows.indexOf(r)]!;
    const truth = (c: Claim): boolean => {
      switch (c.t) {
        case 'greater-every':
          return v(c.a).every((x, i) => x > v(c.b)[i]!);
        case 'total-greater':
          return v(c.a).reduce((s, x) => s + x, 0) > v(c.b).reduce((s, x) => s + x, 0);
        case 'rose-every':
          return v(c.a).every((x, i) => i === 0 || x > v(c.a)[i - 1]!);
        case 'highest-in': {
          const col = table.cols.indexOf(c.col);
          return table.rows.every((r) => r === c.a || v(r)[col]! < v(c.a)[col]!);
        }
      }
    };
    const pool: Claim[] = [];
    for (const a of table.rows) {
      pool.push({ t: 'rose-every', a });
      for (const b of table.rows) if (a !== b) pool.push({ t: 'greater-every', a, b }, { t: 'total-greater', a, b });
      for (const col of table.cols) pool.push({ t: 'highest-in', a, col });
    }
    const trues = pool.filter(truth);
    const falses = pool.filter((c) => !truth(c));
    if (trues.length === 0 || falses.length < 3) retry('claim pool');
    const right = rng.pick(trues);
    const chosen = rng.shuffle([right, ...rng.sample(falses, 3)]);
    const claims = Object.fromEntries(chosen.map((c) => [renderClaim(c), c]));
    if (Object.keys(claims).length !== 4) retry('duplicate claim text');
    const spec: CriticalSpec = { kind: 'claim', table, claims };
    return draft(level, 'claim', `Monthly sales (units): ${renderTable(table)}. Which statement is supported by the data?`, spec, renderClaim(right), Object.keys(claims), 'Check each claim against every number it depends on; "every month" claims fail on a single exception.', []);
  },
};

// ---------- routes ----------
function routeTemplate(via: boolean): Template {
  return {
    id: via ? 'route-via' : 'route-shortest',
    category: CAT,
    subtype: 'ct-route',
    levels: via ? [4, 5] : [2, 3, 4],
    generate(rng, level) {
      const nodes = LETTERS.slice(0, level + 2);
      const edges: [string, string, number][] = [];
      for (let i = 0; i < nodes.length; i++)
        for (let j = i + 1; j < nodes.length; j++) if (rng.bool(0.55)) edges.push([nodes[i]!, nodes[j]!, rng.int(1, 9)]);
      const from = nodes[0]!;
      const to = nodes[nodes.length - 1]!;
      const mid = via ? rng.pick(nodes.slice(1, -1)) : undefined;
      // brute force over simple paths; with a required stop, the trip is two legs
      // (driving back along a road is allowed)
      const shortest = (src: string, dst: string) => {
        let best = Infinity;
        const walk = (at: string, seen: string[], d: number) => {
          if (at === dst) {
            best = Math.min(best, d);
            return;
          }
          for (const [a, b, w] of edges) {
            const nxt = a === at ? b : b === at ? a : null;
            if (nxt && !seen.includes(nxt)) walk(nxt, [...seen, nxt], d + w);
          }
        };
        walk(src, [src], 0);
        return best;
      };
      const best = mid ? shortest(from, mid) + shortest(mid, to) : shortest(from, to);
      if (!Number.isFinite(best)) retry('no route');
      const direct = edges.find((e) => (e[0] === from && e[1] === to) || (e[0] === to && e[1] === from));
      const spec: CriticalSpec = { kind: 'route', edges, from, to, ...(mid ? { via: mid } : {}) };
      return draft(level, via ? 'route-via' : 'route-shortest', `Roads (km): ${edges.map(([a, b, w]) => `${a}–${b} ${w}`).join(', ')}. What is the shortest distance from ${from} to ${to}${mid ? `, if you must pass through ${mid}` : ''}?`, spec, String(best), numOpts(rng, best, direct ? [direct[2]] : []), 'Build up the shortest known distance to each town in turn, always extending the closest unfinished town first.', []);
    },
  };
}

const budgetTemplate: Template = {
  id: 'budget',
  category: CAT,
  subtype: 'ct-budget',
  levels: [3, 4, 5],
  generate(rng, level) {
    const items = ['stall', 'banner', 'flyers', 'music', 'lights', 'prizes'].slice(0, level + 2).map((name) => ({ name, cost: rng.int(2, 9) * 100, value: rng.int(2, 20) }));
    const budget = rng.int(10, 20) * 100;
    let best = 0;
    for (let m = 0; m < 1 << items.length; m++) {
      let c = 0;
      let v = 0;
      items.forEach((it, i) => {
        if (m & (1 << i)) {
          c += it.cost;
          v += it.value;
        }
      });
      if (c <= budget) best = Math.max(best, v);
    }
    // greedy by value (a common wrong approach) should give a different total
    let greedy = 0;
    let left = budget;
    for (const it of [...items].sort((a, b) => b.value - a.value)) {
      if (it.cost > left) continue;
      left -= it.cost;
      greedy += it.value;
    }
    if (greedy === best && level >= 4) retry('greedy works');
    const spec: CriticalSpec = { kind: 'budget', budget, items };
    return draft(level, 'budget', `A fair has ₹${budget} to spend. Options (cost, visitors gained): ${items.map((it) => `${it.name} ₹${it.cost} → ${it.value}`).join('; ')}. Each can be bought once. What is the most visitors the fair can gain?`, spec, String(best), numOpts(rng, best, [greedy, items.reduce((s, it) => s + it.value, 0)]), 'Picking the biggest gain first can waste money; compare combinations that fit the budget.', []);
  },
};

function setsTemplate(q: 'neither' | 'only-one'): Template {
  return {
    id: `sets-${q}`,
    category: CAT,
    subtype: 'ct-sets',
    levels: q === 'neither' ? [1, 2, 3] : [2, 3, 4],
    generate(rng, level) {
      const total = rng.int(30, 120);
      const both = rng.int(2, 20);
      const a = both + rng.int(3, 30);
      const b = both + rng.int(3, 30);
      const neither = total - (a + b - both);
      if (neither < 0) retry('too many');
      const ans = q === 'neither' ? neither : a + b - 2 * both;
      const labels: [string, string] = ['tea', 'coffee'];
      const spec: CriticalSpec = { kind: 'sets', total, a, b, both, labels, q };
      return draft(level, `sets-${q}`, `In a group of ${total} people, ${a} drink tea, ${b} drink coffee and ${both} drink both. How many ${q === 'neither' ? 'drink neither' : 'drink exactly one of the two'}?`, spec, String(ans), numOpts(rng, ans, q === 'neither' ? [total - a - b, total - a - b + 2 * both] : [a + b, a + b - both]), 'People who drink both are inside both counts; subtract them so nobody is counted twice.', [`Only tea: ${a - both}; only coffee: ${b - both}; both: ${both}.`]);
    },
  };
}

// ---------- data sufficiency ----------
const sat = (c: Constraint, x: number): boolean => {
  switch (c.t) {
    case 'multiple':
      return x % c.m === 0;
    case 'remainder':
      return x % c.m === c.r;
    case 'gt':
      return x > c.v;
    case 'lt':
      return x < c.v;
    case 'digit-sum':
      return String(x).split('').reduce((s, d) => s + Number(d), 0) === c.s;
    case 'even':
      return x % 2 === 0;
    case 'odd':
      return x % 2 === 1;
    case 'square':
      return Number.isInteger(Math.sqrt(x));
  }
};
function randomConstraint(rng: Rng, hi: number): Constraint {
  switch (rng.int(0, 7)) {
    case 0:
      return { t: 'multiple', m: rng.int(3, 9) };
    case 1: {
      const m = rng.int(3, 8);
      return { t: 'remainder', m, r: rng.int(1, m - 1) };
    }
    case 2:
      return { t: 'gt', v: rng.int(Math.floor(hi / 2), hi - 2) };
    case 3:
      return { t: 'lt', v: rng.int(3, Math.floor(hi / 2)) };
    case 4:
      return { t: 'digit-sum', s: rng.int(3, 12) };
    case 5:
      return { t: 'even' };
    case 6:
      return { t: 'odd' };
    default:
      return { t: 'square' };
  }
}
const sufficiencyTemplate: Template = {
  id: 'sufficiency',
  category: CAT,
  subtype: 'ct-sufficiency',
  levels: [3, 4, 5],
  generate(rng, level) {
    const lo = 1;
    const hi = level === 3 ? 20 : level === 4 ? 40 : 60;
    const s1 = randomConstraint(rng, hi);
    const s2 = randomConstraint(rng, hi);
    const range = [...Array(hi - lo + 1).keys()].map((i) => i + lo);
    const n1 = range.filter((x) => sat(s1, x)).length;
    const n2 = range.filter((x) => sat(s2, x)).length;
    const n12 = range.filter((x) => sat(s1, x) && sat(s2, x)).length;
    if (n1 === 0 || n2 === 0 || n12 === 0) retry('contradictory statements');
    const key = n1 === 1 && n2 === 1 ? 'each' : n1 === 1 ? 'one' : n2 === 1 ? 'two' : n12 === 1 ? 'both' : 'neither';
    if (key === 'neither' && rng.bool(0.7)) retry('prefer more informative cases');
    const options = Object.values(SUFFICIENCY_OPTIONS);
    const spec: CriticalSpec = { kind: 'sufficiency', lo, hi, s1, s2 };
    return draft(level, 'sufficiency', `x is a whole number from ${lo} to ${hi}. Statement 1: ${renderConstraint(s1)} Statement 2: ${renderConstraint(s2)} Which is true about finding the exact value of x?`, spec, SUFFICIENCY_OPTIONS[key], options, 'List the values each statement allows on its own, then the values both allow together; "enough" means exactly one value is left.', [`Statement 1 allows ${n1} value${n1 === 1 ? '' : 's'}, statement 2 allows ${n2}, together ${n12}.`]);
  },
};

export const CRITICAL_TEMPLATES: Template[] = [
  decisionTemplate('filter-max'),
  decisionTemplate('filter-min'),
  decisionTemplate('weighted'),
  decisionTemplate('dominated'),
  breakEvenTemplate,
  scheduleTemplate('total'),
  scheduleTemplate('earliest-start'),
  deadlinesTemplate,
  tableTemplate('max-change'),
  tableTemplate('share'),
  tableTemplate('consistent'),
  tableTemplate('average-max'),
  eligibilityTemplate('who'),
  eligibilityTemplate('count'),
  diagnoseTemplate,
  claimTemplate,
  routeTemplate(false),
  routeTemplate(true),
  budgetTemplate,
  setsTemplate('neither'),
  setsTemplate('only-one'),
  sufficiencyTemplate,
];
