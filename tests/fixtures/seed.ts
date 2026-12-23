// Shared v1 seed data for unit and browser tests (no IndexedDB imports here).
import type { AnswerRecord, CategoryId, Level } from '@/domain/types';

const CATS: CategoryId[] = ['logical', 'numerical', 'memory', 'spatial', 'verbal'];

export function makeAnswer(i: number): AnswerRecord {
  return {
    id: `a${String(i).padStart(4, '0')}`,
    sessionId: `s${i % 3}`,
    puzzleId: `p${i}`,
    signature: `sig-${i % 7}`,
    category: CATS[i % CATS.length]!,
    subtype: 'test',
    level: ((i % 5) + 1) as Level,
    outcome: i % 4 === 0 ? 'wrong' : 'correct',
    optionsCount: 4,
    responseMs: 1000 + i * 10,
    timestamp: 1_700_000_000_000 + i * 1000,
  };
}

export function seedData(answerCount = 12): Record<string, unknown[]> {
  return {
    meta: [{ key: 'schema', version: 1, appVersion: '0.1.0', createdAt: 1 }],
    prefs: [{ key: 'prefs', theme: 'dark', workoutMinutes: 15, reducedMotion: false }],
    answers: Array.from({ length: answerCount }, (_, i) => makeAnswer(i)),
    sessions: [0, 1, 2].map((i) => ({
      id: `s${i}`,
      kind: 'workout',
      status: 'complete',
      startedAt: 1000 + i,
      endedAt: 2000 + i,
      itemIds: ['p1'],
      position: 1,
      decisions: [],
    })),
    categoryStats: [{ category: 'logical', answered: 4, correct: 3, totalMs: 4000, updatedAt: 5 }],
    levels: [{ category: 'logical', level: 3, floor: 2, changedAt: 5, floorDownWindows: 0 }],
    workouts: [{ date: '2026-12-20', sessionId: 's0', completed: true, score: 512, minutes: 15 }],
    achievements: [{ id: 'first-puzzle', unlockedAt: 9 }],
    streaks: [{ id: 'daily', current: 2, longest: 5, lastDate: '2026-12-20' }],
    recommendations: [{ id: 'r1', createdAt: 9, kind: 'weak', category: 'spatial', text: 't', reason: 'r' }],
  };
}
