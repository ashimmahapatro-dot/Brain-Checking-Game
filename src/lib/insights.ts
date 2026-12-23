// Recomputes and stores streaks, achievements and recommendations, and
// gathers dashboard data. Derived records are recomputed from answers and
// sessions every time, so they can never drift from the data they describe.
// An unlocked achievement keeps its first unlock time and is never removed.
import { metAchievements } from '@/domain/achievements';
import { recommend } from '@/domain/recommendations';
import { localDate } from '@/domain/session';
import { countedDays, streakOf, type Streak } from '@/domain/streaks';
import type { AchievementRecord, AnswerRecord, CategoryId, Level, RecommendationRecord, SessionRecord, WorkoutRecord } from '@/domain/types';
import type { Repository } from '@/persistence/repository';

export interface Progress {
  answers: AnswerRecord[];
  sessions: SessionRecord[];
  streak: Streak;
  achievements: AchievementRecord[];
  /** Achievements unlocked by this call. */
  unlocked: string[];
  recommendations: RecommendationRecord[];
  levels: Partial<Record<CategoryId, Level>>;
  today: WorkoutRecord | null;
}

export async function updateProgress(repo: Repository, now: number): Promise<Progress> {
  const [answers, sessions, levelRecs, stored, oldRecs] = await Promise.all([
    repo.getAll('answers'),
    repo.getAll('sessions'),
    repo.getAll('levels'),
    repo.getAll('achievements'),
    repo.getAll('recommendations'),
  ]);
  const today = localDate(now);
  const streak = streakOf(countedDays(sessions), today);
  await repo.put('streaks', { id: 'daily', current: streak.current, longest: streak.longest, ...(streak.lastDate ? { lastDate: streak.lastDate } : {}) });

  const have = new Set(stored.map((a) => a.id));
  const unlocked = [...metAchievements({ answers, sessions, currentStreak: streak.current })].filter((id) => !have.has(id));
  const fresh = unlocked.map((id) => ({ id, unlockedAt: now }));
  if (fresh.length) await repo.putMany('achievements', fresh);

  const levels = Object.fromEntries(levelRecs.map((l) => [l.category, l.level])) as Partial<Record<CategoryId, Level>>;
  const recs: RecommendationRecord[] = recommend({ answers, sessions, levels, now }).map((r) => ({ ...r, createdAt: now }));
  const keep = new Set(recs.map((r) => r.id));
  for (const r of oldRecs) if (!keep.has(r.id)) await repo.delete('recommendations', r.id);
  if (recs.length) await repo.putMany('recommendations', recs);

  return {
    answers,
    sessions,
    streak,
    achievements: [...stored, ...fresh],
    unlocked,
    recommendations: recs,
    levels,
    today: (await repo.get('workouts', today)) ?? null,
  };
}
