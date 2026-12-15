import type { WeekDay, WeeklyMenu } from '@/types/menu';
import { isIsoDateKey, weekDates, weekdayNameFromIso } from '@/lib/menuDates';
import { normalizeImageUrl } from '@/lib/imageUrl';

/**
 * Illustrations automatiques des menus (lundi → vendredi) et semaine vide.
 * Les photos personnalisées du Personnel restent prioritaires.
 */

export const DAY_PHOTOS: Record<WeekDay, string> = {
  Lundi: 'https://images.unsplash.com/photo-1601050690597-df0568f70950?w=600&h=400&fit=crop',
  Mardi: 'https://images.unsplash.com/photo-1565299585323-38d6b0865b47?w=600&h=400&fit=crop',
  Mercredi: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=600&h=400&fit=crop',
  Jeudi: 'https://images.unsplash.com/photo-1519676867240-f03562e64548?w=600&h=400&fit=crop',
  Vendredi: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=600&h=400&fit=crop',
};

export const dayPhoto = (day: string): string | undefined =>
  (DAY_PHOTOS as Record<string, string>)[day];

const WINGS_PHOTO = 'https://images.unsplash.com/photo-1608039755401-742074f0548d?w=600&h=400&fit=crop';

const DISH_PHOTOS: Array<{ pattern: RegExp; photo: string }> = [
  { pattern: /wings?|chicken/, photo: WINGS_PHOTO },
  { pattern: /tacos?/, photo: DAY_PHOTOS.Mardi },
  { pattern: /pizza/, photo: DAY_PHOTOS.Mercredi },
  { pattern: /crepe|gaufre/, photo: DAY_PHOTOS.Jeudi },
  { pattern: /burger/, photo: DAY_PHOTOS.Vendredi },
  { pattern: /fataya|samossa|samoussa/, photo: DAY_PHOTOS.Lundi },
  { pattern: /thi[eé]b|riz au poisson|riz poisson/, photo: 'https://images.unsplash.com/photo-1547592180-85f173990554?w=600&h=400&fit=crop' },
  { pattern: /yassa/, photo: 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?w=600&h=400&fit=crop' },
  { pattern: /mafe|mafé/, photo: 'https://images.unsplash.com/photo-1512058564366-18510be2db19?w=600&h=400&fit=crop' },
  { pattern: /poulet|poulets/, photo: WINGS_PHOTO },
  { pattern: /riz|spaghetti|pâtes|nouilles/, photo: 'https://images.unsplash.com/photo-1512058564366-18510be2db19?w=600&h=400&fit=crop' },
];

const normaliser = (texte: string): string =>
  texte.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function menuPhoto(
  menu: Pick<WeeklyMenu, 'day' | 'description' | 'items' | 'dessert'> & { image?: string },
): string {
  const custom = normalizeImageUrl(menu.image);
  if (custom) return custom;
  const texte = normaliser([
    menu.description,
    menu.dessert,
    ...(menu.items ?? []).map((item) => item.name),
  ].filter(Boolean).join(' '));
  const dayKey = isIsoDateKey(menu.day) ? weekdayNameFromIso(menu.day) : menu.day;
  const known = DISH_PHOTOS.find(({ pattern }) => pattern.test(texte))?.photo ?? dayPhoto(dayKey);
  if (known) return known;
  return 'https://images.unsplash.com/photo-1547592180-85f173990554?w=600&h=400&fit=crop';
}

/** Semaine vide (lundi → vendredi de la semaine choisie) : seule la cantine publie son contenu. */
export function emptyWeek(weekStartIso?: string): WeeklyMenu[] {
  return weekDates(weekStartIso ? new Date(`${weekStartIso}T12:00:00`) : new Date()).map((day) => ({
    day,
    name: '',
    description: '',
    dessert: '',
    price: 0,
    items: [],
  }));
}
