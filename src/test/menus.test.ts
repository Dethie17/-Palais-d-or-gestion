import { describe, it, expect } from 'vitest';
import { weeklyMenuTotal, menuTicketTotal, sanitizeMenuItem, MAX_ITEMS_PER_DAY, isWeekComplete, isWeekPublishable, publishedDays, hasMenuContent, foldDayPriceIntoItems, encodeMenuDescription, decodeMenuDescription } from '@/lib/menus';
import { DAY_PHOTOS, menuPhoto } from '@/data/cantineWeek';

describe('composition des menus du jour (DG)', () => {
  it('total = somme des prix (négatifs ignorés)', () => {
    expect(weeklyMenuTotal([])).toBe(0);
    expect(
      weeklyMenuTotal([
        { name: 'Mini Fataya', price: 500 },
        { name: 'Jus Naturel', price: 500 },
      ]),
    ).toBe(1000);
    expect(weeklyMenuTotal([{ name: 'Offert', price: 0 }])).toBe(0);
    expect(weeklyMenuTotal([{ name: 'Erreur', price: -200 }])).toBe(0);
  });

  it('prix du ticket : prix unique du jour, sinon somme (compatibilité)', () => {
    expect(menuTicketTotal({ price: 900, items: [{ name: 'A', price: 0 }] })).toBe(900);
    expect(menuTicketTotal({ price: 0, items: [{ name: 'A', price: 500 }] })).toBe(500);
    expect(menuTicketTotal({ items: [] })).toBe(0);
  });

  it('valide un plat : nom requis, prix entier 0–100 000', () => {
    expect(sanitizeMenuItem('  Tacos  ', 1200)).toEqual({ name: 'Tacos', price: 1200 });
    expect(sanitizeMenuItem('Jus', 499.9)).toEqual({ name: 'Jus', price: 499 });
    expect(sanitizeMenuItem('   ', 500)).toBe(null);
    expect(sanitizeMenuItem('Tacos', -50)).toBe(null);
    expect(sanitizeMenuItem('Tacos', 200000)).toBe(null);
    expect(sanitizeMenuItem('Tacos', Number.NaN)).toBe(null);
  });

  it('plafond de plats par jour raisonnable', () => {
    expect(MAX_ITEMS_PER_DAY).toBe(8);
  });

  it('repli sans colonne price : le total du ticket reste juste', () => {
    const items = [
      { name: 'Tacos', price: 0 },
      { name: 'Jus', price: 0 },
    ];
    const folded = foldDayPriceIntoItems(items, 900);
    // Le prix du jour est reporté sur le premier plat, réparti sur les autres.
    expect(menuTicketTotal({ price: 0, items: folded })).toBe(900);
    // Sans plat : on ne fabrique rien.
    expect(foldDayPriceIntoItems([], 900)).toEqual([]);
    // Prix déjà sur les plats : on ne double pas le total.
    const priced = [
      { name: 'A', price: 400 },
      { name: 'B', price: 100 },
    ];
    expect(weeklyMenuTotal(foldDayPriceIntoItems(priced, 900))).toBe(900);
    expect(foldDayPriceIntoItems(items, 0)).toEqual(items);
  });


  it('dessert et image empaquetés dans description (colonnes distantes absentes) puis restitués', () => {
    const stored = encodeMenuDescription('Tacos + Jus', 'Fruit de saison', 'https://example.com/menu.jpg');
    expect(stored).not.toBe('Tacos + Jus');
    expect(decodeMenuDescription(stored)).toEqual({
      description: 'Tacos + Jus',
      dessert: 'Fruit de saison',
      image: 'https://example.com/menu.jpg',
    });
    expect(decodeMenuDescription('Tacos + Jus')).toEqual({ description: 'Tacos + Jus', dessert: '', image: '' });
    expect(encodeMenuDescription('Tacos + Jus', '   ', '   ')).toBe('Tacos + Jus');
    expect(decodeMenuDescription(null)).toEqual({ description: '', dessert: '', image: '' });
  });

  const WEEK = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];

  it('semaine complète = les 5 dates ISO attendues avec un contenu', () => {
    const full = WEEK.map((day) => ({
      day,
      items: [{ name: 'Plat', price: 1000 }],
    }));
    expect(isWeekComplete(full, WEEK)).toBe(true);
    expect(isWeekComplete(full.slice(0, 4), WEEK)).toBe(false);
    expect(isWeekComplete(full.map((m) => (m.day === WEEK[1] ? { ...m, items: [] } : m)), WEEK)).toBe(false);
    expect(isWeekComplete([], WEEK)).toBe(false);
  });

  it('publication possible dès 3 jours composés sur 5', () => {
    const days = WEEK.map((day) => ({
      day,
      items: [{ name: 'Plat', price: 1000 }],
    }));
    expect(isWeekPublishable(days.slice(0, 2), WEEK)).toBe(false);
    expect(isWeekPublishable(days.slice(0, 3), WEEK)).toBe(true);
    expect(isWeekPublishable(days.slice(0, 4), WEEK)).toBe(true);
    expect(isWeekPublishable(days, WEEK)).toBe(true);
    expect(isWeekPublishable([], WEEK)).toBe(false);
    expect(isWeekPublishable([{ day: WEEK[0], items: [] }], WEEK)).toBe(false);
  });

  it('description ou dessert remplissent un jour ; 3 jours suffisent', () => {
    const three = WEEK.slice(0, 3).map((day, i) => ({
      day,
      items: [],
      description: i % 2 === 0 ? 'Tacos + Jus' : '',
      dessert: i % 2 === 0 ? '' : 'Fruit de saison',
    }));
    expect(isWeekPublishable(three, WEEK)).toBe(true);
    expect(publishedDays(three).map((m) => m.day)).toEqual(WEEK.slice(0, 3));
    expect(isWeekPublishable(three.slice(0, 2), WEEK)).toBe(false);
    expect(isWeekPublishable([...three, { day: WEEK[3], items: [], dessert: 'Fruit de saison' }], WEEK)).toBe(true);
    expect(isWeekPublishable([{ day: WEEK[0], items: [], description: '  ', dessert: '' }], WEEK)).toBe(false);
  });

  it('une image seule compte comme contenu, 3 images publient la semaine', () => {
    const two = [
      { day: WEEK[0], items: [], description: '', dessert: '', image: 'https://example.com/lundi.jpg' },
      { day: WEEK[1], items: [], description: '', dessert: '', image: '   ' },
    ];
    expect(hasMenuContent(two[0])).toBe(true);
    expect(hasMenuContent(two[1])).toBe(false);
    expect(isWeekPublishable(two, WEEK)).toBe(false);
    expect(publishedDays(two).map((m) => m.day)).toEqual([WEEK[0]]);
    expect(isWeekPublishable([
      ...two,
      { day: WEEK[2], items: [], description: '', dessert: '', image: 'https://example.com/mercredi.jpg' },
    ], WEEK)).toBe(false);
    expect(isWeekPublishable([
      { day: WEEK[0], items: [], description: '', dessert: '', image: 'https://example.com/lundi.jpg' },
      { day: WEEK[1], items: [], description: '', dessert: '', image: 'https://example.com/mardi.jpg' },
      { day: WEEK[2], items: [], description: '', dessert: '', image: 'https://example.com/mercredi.jpg' },
    ], WEEK)).toBe(true);
  });

  it('jours publiés = ceux avec un plat, une description, un dessert ou une image', () => {
    const menus = [
      { day: 'Lundi', items: [{ name: 'A', price: 500 }] },
      { day: 'Mardi', items: [], description: 'Tacos + Jus' },
      { day: 'Mercredi', items: [], dessert: 'Fruit de saison' },
      { day: 'Jeudi', items: null as never },
    ];
    expect(publishedDays(menus).map((m) => m.day)).toEqual(['Lundi', 'Mardi', 'Mercredi']);
    expect(publishedDays([])).toEqual([]);
  });

  it('photo du plat adaptée depuis description / plats / dessert', () => {
    expect(
      menuPhoto({
        day: 'Lundi',
        description: 'Poulets wings potatoes + sauce',
        items: [{ name: 'Chandwitch Poulet', price: 900 }],
        dessert: 'Jus d’orange',
      }),
    ).toBe('https://images.unsplash.com/photo-1608039755401-742074f0548d?w=600&h=400&fit=crop');
  });

  it('photo personnalisée prioritaire sur les illustrations automatiques', () => {
    expect(menuPhoto({
      day: 'Mardi',
      description: 'Tacos',
      items: [],
      dessert: '',
      image: 'https://example.com/menu-personnalise.jpg',
    })).toBe('https://example.com/menu-personnalise.jpg');
  });

  it('photo du jour quand aucun ingrédient connu n’est décrit', () => {
    expect(menuPhoto({ day: 'Mardi', description: 'Le généreux : complets + dessert', items: [], dessert: '' })).toBe(DAY_PHOTOS.Mardi);
  });
});
