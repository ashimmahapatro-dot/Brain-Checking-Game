// Main database schema (version 1) and record validators.
// Every store uses an inline keyPath, so a snapshot row always carries its key.
import { CATEGORY_IDS, type CategoryId } from '@/domain/types';

export const DB_NAME = 'brainforge';
export const SCHEMA_VERSION = 1;
export const APP_VERSION = '0.1.0';

export interface IndexDef {
  name: string;
  keyPath: string;
  unique?: boolean;
}
export interface StoreDef {
  keyPath: string;
  indexes?: IndexDef[];
}

export const V1_STORES: Record<string, StoreDef> = {
  meta: { keyPath: 'key' },
  prefs: { keyPath: 'key' },
  answers: {
    keyPath: 'id',
    indexes: [
      { name: 'category', keyPath: 'category' },
      { name: 'timestamp', keyPath: 'timestamp' },
      { name: 'sessionId', keyPath: 'sessionId' },
    ],
  },
  sessions: {
    keyPath: 'id',
    indexes: [
      { name: 'kind', keyPath: 'kind' },
      { name: 'startedAt', keyPath: 'startedAt' },
    ],
  },
  categoryStats: { keyPath: 'category' },
  levels: { keyPath: 'category' },
  workouts: { keyPath: 'date' },
  achievements: { keyPath: 'id' },
  streaks: { keyPath: 'id' },
  recommendations: { keyPath: 'id', indexes: [{ name: 'createdAt', keyPath: 'createdAt' }] },
};

export type Validator = (record: unknown) => boolean;
export type ValidatorMap = Record<string, Validator>;

const isObj = (r: unknown): r is Record<string, unknown> => typeof r === 'object' && r !== null && !Array.isArray(r);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isLevel = (v: unknown) => isNum(v) && Number.isInteger(v) && v >= 1 && v <= 5;
const isCategory = (v: unknown): v is CategoryId => typeof v === 'string' && (CATEGORY_IDS as readonly string[]).includes(v);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const V1_VALIDATORS: ValidatorMap = {
  meta: (r) => isObj(r) && r.key === 'schema' && isNum(r.version) && isStr(r.appVersion),
  prefs: (r) =>
    isObj(r) &&
    r.key === 'prefs' &&
    ['system', 'dark', 'light'].includes(r.theme as string) &&
    [10, 15, 20].includes(r.workoutMinutes as number) &&
    typeof r.reducedMotion === 'boolean' &&
    (r.sound === undefined || typeof r.sound === 'boolean') &&
    (r.vibration === undefined || typeof r.vibration === 'boolean') &&
    (r.weeklyGoal === undefined || [3, 4, 5, 6, 7].includes(r.weeklyGoal as number)),
  answers: (r) =>
    isObj(r) &&
    isStr(r.id) &&
    isStr(r.sessionId) &&
    isStr(r.puzzleId) &&
    typeof r.signature === 'string' &&
    isCategory(r.category) &&
    typeof r.subtype === 'string' &&
    isLevel(r.level) &&
    ['correct', 'wrong', 'skip', 'timeout'].includes(r.outcome as string) &&
    isNum(r.optionsCount) &&
    r.optionsCount >= 0 &&
    isNum(r.responseMs) &&
    r.responseMs >= 0 &&
    isNum(r.timestamp) &&
    (r.review === undefined || r.review === true),
  sessions: (r) =>
    isObj(r) &&
    isStr(r.id) &&
    ['assessment', 'workout', 'practice'].includes(r.kind as string) &&
    ['in-progress', 'complete', 'incomplete'].includes(r.status as string) &&
    isNum(r.startedAt) &&
    Array.isArray(r.itemIds) &&
    isNum(r.position) &&
    Array.isArray(r.decisions) &&
    (r.review === undefined || r.review === true),
  categoryStats: (r) =>
    isObj(r) && isCategory(r.category) && isNum(r.answered) && isNum(r.correct) && isNum(r.totalMs) && isNum(r.updatedAt),
  levels: (r) =>
    isObj(r) &&
    isCategory(r.category) &&
    isLevel(r.level) &&
    (r.floor === undefined || isLevel(r.floor)) &&
    isNum(r.changedAt) &&
    isNum(r.floorDownWindows),
  workouts: (r) =>
    isObj(r) &&
    typeof r.date === 'string' &&
    DATE_RE.test(r.date) &&
    isStr(r.sessionId) &&
    typeof r.completed === 'boolean' &&
    (r.score === null || isNum(r.score)) &&
    isNum(r.minutes),
  achievements: (r) => isObj(r) && isStr(r.id) && isNum(r.unlockedAt),
  streaks: (r) =>
    isObj(r) &&
    r.id === 'daily' &&
    isNum(r.current) &&
    isNum(r.longest) &&
    (r.lastDate === undefined || (typeof r.lastDate === 'string' && DATE_RE.test(r.lastDate))),
  recommendations: (r) =>
    isObj(r) && isStr(r.id) && isNum(r.createdAt) && isStr(r.kind) && typeof r.text === 'string' && typeof r.reason === 'string',
};
