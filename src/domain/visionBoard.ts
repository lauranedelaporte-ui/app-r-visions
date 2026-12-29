import type { VisionItem } from '@/db/types';

/** Collage de l'accueil : l'année en cours, ou à défaut la dernière année remplie. Photos d'abord. */
export function boardItems(vision: VisionItem[], thisYear: number, max = 7): { year: number; items: VisionItem[]; photos: number } {
  const usable = vision.filter((v) => (v.type === 'image' ? !!v.fileId : !!v.text?.trim()));
  const years = [...new Set(usable.map((v) => v.year))].sort((a, b) => b - a);
  const year = years.includes(thisYear) ? thisYear : years.find((y) => y < thisYear) ?? years[0] ?? thisYear;
  const mine = usable.filter((v) => v.year === year).sort((a, b) => a.order - b.order);
  const photos = mine.filter((v) => v.type === 'image');
  return { year, items: [...photos, ...mine.filter((v) => v.type !== 'image')].slice(0, max), photos: photos.length };
}
