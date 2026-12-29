import { describe, expect, it } from 'vitest';
import { droppedStart, minuteAt, movedStart, resizedDuration, swipeDir } from '@/domain/agendaMove';
import { yearNumbers, yearsWithData } from '@/domain/year';
import { boardItems } from '@/domain/visionBoard';
import type { VisionItem } from '@/db/types';
import { session, task, goal } from './factories';

describe('déplacer un créneau', () => {
  it('se cale sur le quart d’heure et ignore un tremblement du doigt', () => {
    expect(minuteAt(76 * 9.5, 76)).toBe(570);
    expect(movedStart(550, 560, 565)).toBe(550);
    expect(movedStart(550, 560, 622)).toBe(610);
  });
  it('reste dans la journée', () => {
    expect(movedStart(30, 30, -200)).toBe(0);
    expect(movedStart(1380, 1380, 3000)).toBe(1425);
    expect(droppedStart(614)).toBe(600);
  });
  it('étire sans descendre sous un quart d’heure ni passer minuit', () => {
    expect(resizedDuration(600, 50, 4)).toBe(50);
    expect(resizedDuration(600, 60, 31)).toBe(90);
    expect(resizedDuration(600, 60, -300)).toBe(15);
    expect(resizedDuration(1380, 30, 300)).toBe(60);
  });
  it('un défilement vertical n’est pas un balayage', () => {
    expect(swipeDir(-120, 20, 200)).toBe(1);
    expect(swipeDir(120, 20, 200)).toBe(-1);
    expect(swipeDir(-70, 200, 200)).toBe(0);
    expect(swipeDir(-120, 0, 1500)).toBe(0);
  });
});

describe('mon année en chiffres', () => {
  const d = {
    tasks: [task({ status: 'done', completedAt: '2026-03-02T10:00:00' }), task({ status: 'done', completedAt: '2025-03-02T10:00:00' }), task()],
    sessions: [session({ start: '2026-03-03T10:00:00', min: 90 })],
    habitLogs: [{ id: 'l', habitId: 'h', date: '2026-03-04', count: 2, createdAt: '' }],
    goals: [goal({ status: 'done', statusChangedAt: '2026-05-01T10:00:00' }), goal()],
    xp: [], dayMarks: [], journal: [],
  };
  it('ne compte que l’année demandée', () => {
    const y = yearNumbers(d, 2026);
    expect(y).toMatchObject({ tasks: 1, minutes: 90, habits: 2, goals: 1, activeDays: 3, bestStreak: 3 });
    expect(y.byDay.get('2026-03-02')).toBe(1);
    expect(yearNumbers(d, 2027)).toMatchObject({ tasks: 0, minutes: 0, bestStreak: 0 });
    expect(yearsWithData(d, new Date(2027, 0, 1))).toEqual([2025, 2026, 2027]);
  });
});

describe('vision board de l’accueil', () => {
  const v = (p: Partial<VisionItem>): VisionItem => ({ id: 'v', year: 2026, category: 'quotidien', type: 'affirmation', text: 'x', size: 'm', order: 0, createdAt: '', ...p });
  it('met les photos d’abord et garde la dernière année remplie', () => {
    const items = [v({ id: 'a' }), v({ id: 'p', type: 'image', fileId: 'f', order: 5 }), v({ id: 'old', year: 2025 }), v({ id: 'vide', type: 'image' })];
    expect(boardItems(items, 2027)).toMatchObject({ year: 2026, photos: 1 });
    expect(boardItems(items, 2027).items.map((x) => x.id)).toEqual(['p', 'a']);
    expect(boardItems([], 2027).items).toEqual([]);
  });
});
