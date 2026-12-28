// Core domain types shared by puzzles, scoring, adaptation and persistence.

export const CATEGORY_IDS = [
  'logical',
  'numerical',
  'pattern',
  'memory',
  'spatial',
  'verbal',
  'attention',
  'math',
  'critical',
  'speed',
] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];

export const CATEGORY_NAMES: Record<CategoryId, string> = {
  logical: 'Logical reasoning',
  numerical: 'Numerical reasoning',
  pattern: 'Pattern recognition',
  memory: 'Memory',
  spatial: 'Spatial reasoning',
  verbal: 'Verbal reasoning',
  attention: 'Attention to detail',
  math: 'Mathematical reasoning',
  critical: 'Critical thinking',
  speed: 'Processing speed',
};

export const LEVELS = [1, 2, 3, 4, 5] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_NAMES: Record<Level, string> = {
  1: 'Beginner',
  2: 'Easy',
  3: 'Intermediate',
  4: 'Advanced',
  5: 'Expert',
};

export type ValidationStatus = 'validated' | 'runtime-validated' | 'rejected';

/** One machine-checkable explanation step (see PLAN.md §5). */
export interface ExplanationStep {
  text: string;
  /** Optional value the checker recomputes independently. */
  check?: { kind: string; input: unknown; expected: unknown };
}

export interface Puzzle {
  id: string;
  category: CategoryId;
  subtype: string;
  difficulty: Level;
  question: string;
  options?: string[];
  correctAnswer: string;
  explanation: ExplanationStep[];
  solvingMethod: string;
  estimatedDifficulty: number;
  timeLimit?: number;
  validationStatus: ValidationStatus;
  /** Structural signature used for duplicate detection. */
  signature: string;
  /** Renderer-specific stimulus data (SVG shapes, memory sequences, ...). */
  data?: unknown;
}

export type AnswerOutcome = 'correct' | 'wrong' | 'skip' | 'timeout';
export type SessionKind = 'assessment' | 'workout' | 'practice';
export type SessionStatus = 'in-progress' | 'complete' | 'incomplete';

export interface AnswerRecord {
  id: string;
  sessionId: string;
  puzzleId: string;
  signature: string;
  category: CategoryId;
  subtype: string;
  level: Level;
  outcome: AnswerOutcome;
  /** Number of options; 0 for free-entry answers. */
  optionsCount: number;
  responseMs: number;
  timestamp: number;
  /** Given in a "Review mistakes" session: never counts toward a level or time reference. */
  review?: true;
}

export interface SessionRecord {
  id: string;
  kind: SessionKind;
  status: SessionStatus;
  startedAt: number;
  endedAt?: number;
  category?: CategoryId;
  form?: 'A' | 'B' | 'C';
  itemIds: string[];
  position: number;
  /** Adaptive decision reasons recorded during the session. */
  /** `level` is the level after the decision (recorded from Phase 7 on; absent in older records). */
  decisions: { category: CategoryId; decision: 'up' | 'down' | 'stay'; ruleId: string; reason: string; at: number; level?: Level }[];
  /** A "Review mistakes" practice session: its answers never change levels. */
  review?: true;
  /** "Why this puzzle" per item id, fixed when the session first opens (absent in older records and assessments). */
  why?: Record<string, string>;
}

export interface PrefsRecord {
  key: 'prefs';
  theme: 'system' | 'dark' | 'light';
  workoutMinutes: 10 | 15 | 20;
  reducedMotion: boolean;
  /** Answer tones; missing means on. */
  sound?: boolean;
  /** Vibration on mistakes (Android); missing means on. */
  vibration?: boolean;
  /** Days a week to aim for (Monday–Sunday); missing means off. */
  weeklyGoal?: 3 | 4 | 5 | 6 | 7;
  lastExportAt?: number;
}

export interface MetaRecord {
  key: 'schema';
  version: number;
  appVersion: string;
  createdAt: number;
}

export interface CategoryStatsRecord {
  category: CategoryId;
  answered: number;
  correct: number;
  totalMs: number;
  updatedAt: number;
}

export interface LevelStateRecord {
  category: CategoryId;
  level: Level;
  /** Assessment floor; undefined when no complete assessment exists. */
  floor?: Level;
  /** Timestamp of the last level change (window start). */
  changedAt: number;
  floorDownWindows: number;
}

export interface WorkoutRecord {
  date: string; // YYYY-MM-DD, local
  sessionId: string;
  completed: boolean;
  score: number | null;
  minutes: number;
}

export interface AchievementRecord {
  id: string;
  unlockedAt: number;
}

export interface StreakRecord {
  id: 'daily';
  current: number;
  longest: number;
  lastDate?: string;
}

export interface RecommendationRecord {
  id: string;
  createdAt: number;
  kind: 'weak' | 'strong' | 'exercise' | 'weekly' | 'insufficient';
  category?: CategoryId;
  text: string;
  reason: string;
}
