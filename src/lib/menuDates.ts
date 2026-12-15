export function menuMonthDays(year: number, monthIndex: number, startDay = 1): string[] {
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  const days: string[] = [];
  for (let day = startDay; day <= lastDay; day += 1) {
    days.push(`${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  return days;
}

export function isIsoDateKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Date locale à partir d'une clé YYYY-MM-DD (sans décalage UTC). */
export function parseIsoDate(dateKey: string): Date | null {
  if (!isIsoDateKey(dateKey)) return null;
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) return null;
  return date;
}

export function localDateKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

/** Lundi de la semaine de la date (semaine cantine lundi → vendredi). */
export function startOfWeek(date = new Date()): Date {
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(date, diff);
}

export function startOfWeekIso(date = new Date()): string {
  return localDateKey(startOfWeek(date));
}

/** Les 5 dates ISO de la semaine (lundi → vendredi). */
export function weekDatesOf(weekStartIso: string): string[] {
  const start = parseIsoDate(weekStartIso) ?? startOfWeek();
  return Array.from({ length: 5 }, (_, index) => localDateKey(addDays(start, index)));
}

export function weekDates(date = new Date()): string[] {
  return weekDatesOf(startOfWeekIso(date));
}

export function weekEndIso(weekStartIso: string): string {
  const dates = weekDatesOf(weekStartIso);
  return dates[4] ?? weekStartIso;
}

export function shiftWeek(weekStartIso: string, weeks: number): string {
  const start = parseIsoDate(weekStartIso) ?? startOfWeek();
  return localDateKey(addDays(start, weeks * 7));
}

export function menuDateLabel(dateKey: string): string {
  const date = parseIsoDate(dateKey);
  if (!date) return dateKey;
  const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' }).format(date);
  const month = new Intl.DateTimeFormat('fr-FR', { month: 'long' }).format(date);
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${date.getDate()} ${month}`;
}

/** « Lun. 14 » pour les listes compactes. */
export function menuShortDateLabel(dateKey: string): string {
  const date = parseIsoDate(dateKey);
  if (!date) return dateKey;
  const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(date);
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${date.getDate()}`;
}

/** Nom du jour de la semaine pour une date ISO (sert aux photos automatiques). */
export function weekdayNameFromIso(dateKey: string): string {
  const date = parseIsoDate(dateKey);
  if (!date) return dateKey;
  const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' }).format(date);
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}`;
}

export function weekRangeLabel(weekStartIso: string): string {
  const start = parseIsoDate(weekStartIso);
  if (!start) return weekStartIso;
  const end = addDays(start, 4);
  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
  const monthYear = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(end);
  const startDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric' }).format(start);
  const endDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric' }).format(end);
  if (sameMonth) return `Semaine du ${startDay} au ${endDay} ${monthYear}`;
  const startFull = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(start);
  const endFull = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(end);
  return `Semaine du ${startFull} au ${endFull}`;
}
