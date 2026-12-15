import { describe, expect, it } from 'vitest';
import {
  isIsoDateKey,
  localDateKey,
  menuDateLabel,
  menuShortDateLabel,
  parseIsoDate,
  shiftWeek,
  startOfWeekIso,
  weekDatesOf,
  weekRangeLabel,
  weekdayNameFromIso,
} from '@/lib/menuDates';

describe('semaine de menus (lundi → vendredi)', () => {
  it('calcule le lundi de la semaine, y compris depuis un dimanche', () => {
    expect(startOfWeekIso(new Date(2026, 11, 16))).toBe('2026-12-14');
    expect(startOfWeekIso(new Date(2026, 11, 20))).toBe('2026-12-14');
    expect(startOfWeekIso(new Date(2026, 11, 13))).toBe('2026-12-07');
  });

  it('renvoie les 5 dates ISO de la semaine', () => {
    expect(weekDatesOf('2026-12-14')).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
    ]);
  });

  it('navigue de semaine en semaine', () => {
    expect(shiftWeek('2026-12-14', 1)).toBe('2026-12-21');
    expect(shiftWeek('2026-12-14', -1)).toBe('2026-12-07');
  });

  it('valide et formate les clés ISO', () => {
    expect(isIsoDateKey('2026-12-14')).toBe(true);
    expect(isIsoDateKey('2026-12-14T10:00:00')).toBe(false);
    expect(parseIsoDate('2026-02-30')).toBeNull();
    expect(localDateKey(new Date(2026, 11, 14))).toBe('2026-12-14');
    expect(weekdayNameFromIso('2026-12-14')).toBe('Lundi');
    expect(menuDateLabel('2026-12-14')).toBe('Lundi 14 décembre');
    expect(menuShortDateLabel('2026-12-14')).toBe('Lun. 14');
    expect(weekRangeLabel('2026-12-14')).toContain('Semaine du lundi 14 au vendredi 18 décembre 2026');
  });
});
