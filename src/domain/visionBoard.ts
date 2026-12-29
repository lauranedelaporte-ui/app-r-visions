import type { VisionItem } from '@/db/types';

/** Collage de l'accueil : uniquement des photos (pas de phrases). L'année en cours, ou à défaut la dernière qui en a. */
export function boardPhotos(vision: VisionItem[], thisYear: number, max = 8): { year: number; photos: VisionItem[] } {
  const usable = vision.filter((v) => v.type === 'image' && !!v.fileId);
  const years = [...new Set(usable.map((v) => v.year))].sort((a, b) => b - a);
  const year = years.includes(thisYear) ? thisYear : years.find((y) => y < thisYear) ?? years[0] ?? thisYear;
  return { year, photos: usable.filter((v) => v.year === year).sort((a, b) => a.order - b.order).slice(0, max) };
}
