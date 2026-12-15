import type { WeeklyMenuItem } from '@/types/menu';
import { normalizeImageUrl } from '@/lib/imageUrl';
import { weekDates } from '@/lib/menuDates';

/** Nombre max de plats par menu du jour (cantine : entrée + plat + dessert + boisson…). */
export const MAX_ITEMS_PER_DAY = 8;

/** Total du menu : somme des prix, montants négatifs ignorés (robuste aux vieux stocks). */
export function weeklyMenuTotal(items: WeeklyMenuItem[] | null | undefined): number {
  if (!Array.isArray(items)) return 0;
  return items.reduce((s, it) => s + Math.max(0, Math.floor(Number(it?.price) || 0)), 0);
}

/**
 * Prix du ticket du jour : le prix UNIQUE saisi par le Personnel quand il est
 * défini (> 0), sinon la somme des prix (compatibilité anciens stocks).
 */
export function menuTicketTotal(menu: { price?: number; items: WeeklyMenuItem[] | null | undefined }): number {
  const solo = Math.floor(Number(menu?.price) || 0);
  if (solo > 0) return solo;
  return weeklyMenuTotal(menu?.items);
}

/**
 * Replie le prix UNIQUE du jour dans la liste des plats.
 *
 * Utilisé en repli quand la colonne `weekly_menus.price` n'existe pas encore
 * en base (installation non migrée) : plutôt que de perdre le prix, on le
 * porte sur le premier plat pour que `menuTicketTotal` (somme des prix) rende
 * le bon total. Invisible à l'écran (les plats s'affichent sans prix) et sans
 * double comptage une fois la colonne `price` présente (elle est prioritaire).
 */
export function foldDayPriceIntoItems(items: WeeklyMenuItem[], price: number): WeeklyMenuItem[] {
  const target = Math.max(0, Math.floor(Number(price) || 0));
  if (target <= 0 || !Array.isArray(items) || items.length === 0) return items;
  const rest = items.slice(1).reduce((s, it) => s + Math.max(0, Math.floor(Number(it?.price) || 0)), 0);
  return [{ ...items[0], price: Math.max(0, target - rest) }, ...items.slice(1)];
}

/** Contenu minimal d'un menu : un plat, une description, un dessert ou une image. */
export type MenuContent = {
  day: string;
  items?: WeeklyMenuItem[] | null;
  description?: string | null;
  dessert?: string | null;
  image?: string | null;
};

/** Un jour est composé dès qu'il porte au moins un plat, une description, un dessert ou une image. */
export function hasMenuContent(menu: MenuContent): boolean {
  return (
    (Array.isArray(menu.items) && menu.items.length > 0) ||
    !!menu.description?.trim() ||
    !!menu.dessert?.trim() ||
    !!menu.image?.trim()
  );
}

/** Jours composés — seuls ceux-là sont affichés aux parents. */
export function publishedDays<T extends MenuContent>(menus: T[]): T[] {
  return menus.filter(hasMenuContent);
}

/** Nombre minimum de jours composés pour publier une semaine. */
export const MIN_WEEK_PUBLISH_DAYS = 3;

/**
 * Semaine complète : chacun des 5 jours attendus (lundi → vendredi de la
 * semaine choisie) porte un contenu.
 */
export function isWeekComplete(menus: MenuContent[], expectedDays: string[] = weekDates()): boolean {
  if (expectedDays.length === 0) return false;
  return expectedDays.every((day) => {
    const menu = menus.find((item) => item.day === day);
    return !!menu && hasMenuContent(menu);
  });
}

/**
 * Publication autorisée dès 3 jours composés sur les 5 (semaine courte,
 * jour férié, vendredi sans cantine…). Les jours vides restent non publiés.
 */
export function isWeekPublishable(menus: MenuContent[], expectedDays: string[] = weekDates()): boolean {
  if (expectedDays.length === 0) return false;
  const composed = expectedDays.filter((day) => {
    const menu = menus.find((item) => item.day === day);
    return !!menu && hasMenuContent(menu);
  }).length;
  return composed >= Math.min(MIN_WEEK_PUBLISH_DAYS, expectedDays.length);
}

/** Normalise un plat saisi par le DG : nom requis, prix entier ≥ 0, sinon null. */
export function sanitizeMenuItem(name: string, price: number): WeeklyMenuItem | null {
  const clean = name.trim().slice(0, 60);
  const amount = Math.floor(Number(price));
  if (!clean || !Number.isFinite(amount) || amount < 0 || amount > 100000) return null;
  return { name: clean, price: amount };
}

/**
 * La table distante n'a pas de colonne `dessert` : on replie le dessert dans
 * `description` avec un marqueur interne, puis on le ressort à la lecture.
 * L'écran ne voit jamais le marqueur (description nettoyée + champ dessert).
 */
const DESSERT_MARKER = '\n[dessert]';
const IMAGE_MARKER = '\n[menu-image]';

/** Empaquette description + dessert + image pour la colonne `description` distante. */
export function encodeMenuDescription(description: string, dessert?: string, image?: string): string {
  const cleanDescription = (description ?? '').trim();
  const cleanDessert = (dessert ?? '').trim().slice(0, 60);
  const cleanImage = normalizeImageUrl(image).slice(0, 500);
  let encoded = cleanDescription;
  if (cleanDessert) encoded += `${DESSERT_MARKER}${cleanDessert}`;
  if (cleanImage) encoded += `${IMAGE_MARKER}${cleanImage}`;
  return encoded.slice(0, 1000);
}

/** Dépaquette la colonne `description` distante en description, dessert et image. */
export function decodeMenuDescription(raw: string | null | undefined): { description: string; dessert: string; image: string } {
  let text = typeof raw === 'string' ? raw : '';
  let image = '';
  const imageIndex = text.lastIndexOf(IMAGE_MARKER);
  if (imageIndex !== -1) {
    image = normalizeImageUrl(text.slice(imageIndex + IMAGE_MARKER.length)).slice(0, 500);
    text = text.slice(0, imageIndex);
  }
  const dessertIndex = text.lastIndexOf(DESSERT_MARKER);
  if (dessertIndex === -1) return { description: text.trim(), dessert: '', image };
  return {
    description: text.slice(0, dessertIndex).trim(),
    dessert: text.slice(dessertIndex + DESSERT_MARKER.length).trim(),
    image,
  };
}
