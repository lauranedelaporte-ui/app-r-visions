import {
  Home, Target, CalendarDays, Timer, Repeat, BarChart3, Sparkles, BookHeart, History, Wallet, Trophy, Bot, Settings, FolderKanban, Sunrise, ClipboardCheck, LayoutGrid,
} from 'lucide-react';

export const NAV_GROUPS = [
  {
    title: 'Piloter',
    items: [
      { to: '/', label: 'Accueil', icon: Home },
      { to: '/rituel', label: 'Rituel du jour', icon: Sunrise },
      { to: '/agenda', label: 'Agenda', icon: CalendarDays },
      { to: '/chrono', label: 'Chronomètre', icon: Timer },
    ],
  },
  {
    title: 'Construire',
    items: [
      { to: '/vision', label: 'Ma vie idéale', icon: Sparkles },
      { to: '/objectifs', label: 'Objectifs', icon: Target },
      { to: '/projets', label: 'Projets', icon: FolderKanban },
      { to: '/habitudes', label: 'Habitudes & identité', icon: Repeat },
      { to: '/finances', label: 'Finances', icon: Wallet },
    ],
  },
  {
    title: 'Grandir',
    items: [
      { to: '/interieur', label: 'Intérieur & journal', icon: BookHeart },
      { to: '/progression', label: 'Progression & récompenses', icon: Trophy },
      { to: '/stats', label: 'Statistiques', icon: BarChart3 },
      { to: '/bilans', label: 'Bilans', icon: ClipboardCheck },
      { to: '/evolution', label: 'Mon évolution', icon: History },
    ],
  },
  {
    title: 'Outils',
    items: [
      { to: '/assistant', label: 'Assistant', icon: Bot },
      { to: '/reglages', label: 'Réglages & intégrations', icon: Settings },
    ],
  },
];

export const BOTTOM_NAV = [
  { to: '/', label: 'Accueil', icon: Home },
  { to: '/objectifs', label: 'Objectifs', icon: Target },
  { to: '/agenda', label: 'Agenda', icon: CalendarDays },
  { to: '/chrono', label: 'Chrono', icon: Timer },
  { to: '/plus', label: 'Plus', icon: LayoutGrid },
];
