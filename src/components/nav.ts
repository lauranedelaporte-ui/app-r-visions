import {
  Home, Target, CalendarDays, ListChecks, Gift, Timer, Repeat, BarChart3, Sparkles, BookHeart, History, Wallet, Trophy, Bot, Settings, FolderKanban, Coins, Sunrise, Clapperboard, ClipboardCheck, LayoutGrid, Hourglass, Mail, Trash2,
} from 'lucide-react';

export const NAV_GROUPS = [
  {
    title: 'Piloter',
    items: [
      { to: '/', label: 'Accueil', icon: Home },
      { to: '/rituel', label: 'Rituel du jour', icon: Sunrise },
      { to: '/taches', label: 'Mes tâches', icon: ListChecks },
      { to: '/agenda', label: 'Agenda', icon: CalendarDays },
      { to: '/chrono', label: 'Chronomètre', icon: Timer },
      { to: '/focus', label: 'Focus 15 min', icon: Hourglass },
    ],
  },
  {
    title: 'Construire',
    items: [
      { to: '/vision', label: 'Ma vie idéale', icon: Sparkles },
      { to: '/objectifs', label: 'Objectifs', icon: Target },
      { to: '/projets', label: 'Projets', icon: FolderKanban },
      { to: '/cadeaux', label: 'Cadeaux de Noël', icon: Gift },
      { to: '/habitudes', label: 'Habitudes & identité', icon: Repeat },
      { to: '/finances', label: 'Finances', icon: Wallet },
      { to: '/revenus', label: 'Mes revenus', icon: Coins },
      { to: '/tiktok', label: 'Mes comptes TikTok', icon: Clapperboard },
    ],
  },
  {
    title: 'Grandir',
    items: [
      { to: '/interieur', label: 'Intérieur & journal', icon: BookHeart },
      { to: '/corbeille', label: 'Corbeille à pensées', icon: Trash2 },
      { to: '/lettres', label: 'Lettre au futur', icon: Mail },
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
  { to: '/taches', label: 'Tâches', icon: ListChecks },
  { to: '/agenda', label: 'Agenda', icon: CalendarDays },
  { to: '/objectifs', label: 'Objectifs', icon: Target },
  { to: '/plus', label: 'Plus', icon: LayoutGrid },
];
