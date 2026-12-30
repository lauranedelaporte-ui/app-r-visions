import type { ArtKind } from '@/domain/goalBoard';

/** Petite palette du style « Clair » : 0 bordeaux, 1 vieux rose, 2 caramel, 3 sauge, 4 prune (couleurs dans index.css). */
const ROUTES: Record<string, number> = {
  '/': 0, '/rituel': 2, '/taches': 3, '/agenda': 1, '/chrono': 4,
  '/vision': 1, '/objectifs': 0, '/projets': 2, '/cadeaux': 3, '/habitudes': 4, '/finances': 3, '/revenus': 2, '/tiktok': 1,
  '/interieur': 1, '/progression': 2, '/stats': 4, '/bilans': 3, '/evolution': 0,
  '/focus': 2, '/corbeille': 3, '/lettres': 4,
  '/assistant': 4, '/reglages': 2,
};
export const toneOf = (to: string) => `tone-${ROUTES[to] ?? 0}`;

const ART: Record<ArtKind, number> = { cochon: 1, plante: 3, maison: 2, livres: 4, gourde: 0, bocal: 0 };
export const toneOfArt = (kind: ArtKind) => `tone-${ART[kind]}`;
