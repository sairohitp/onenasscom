import { Award, Briefcase, Building2, Car, Cpu, Flag, Globe, GraduationCap, HeartPulse, Landmark, Leaf, Lightbulb, Rocket, ShieldCheck, ShoppingBag, Sprout, Star, Target, Trophy, Users, Wallet, Zap, type LucideIcon } from 'lucide-react';

/** Icons a person may choose for a campaign in its settings. Nothing shows until one is chosen. */
export const ENTITY_ICONS: Record<string, [string, LucideIcon]> = {
  trophy: ['Trophy', Trophy], award: ['Award', Award], rocket: ['Rocket', Rocket], lightbulb: ['Idea', Lightbulb], target: ['Target', Target],
  flag: ['Flag', Flag], star: ['Star', Star], zap: ['Energy', Zap], cpu: ['Technology', Cpu], car: ['Mobility', Car], 'shopping-bag': ['Retail', ShoppingBag],
  'heart-pulse': ['Health', HeartPulse], leaf: ['Climate', Leaf], sprout: ['Agriculture', Sprout], wallet: ['Finance', Wallet], landmark: ['Government', Landmark],
  'shield-check': ['Security', ShieldCheck], 'graduation-cap': ['Education', GraduationCap], building: ['Enterprise', Building2], briefcase: ['Business', Briefcase],
  users: ['Community', Users], globe: ['Global', Globe],
};

/** The icon chosen in a campaign's settings (settings.icon), or nothing. */
export function EntityIcon({ name, className }: { name?: string; className?: string }) {
  const I = name ? ENTITY_ICONS[name]?.[1] : undefined;
  return I ? <I className={className} aria-hidden /> : null;
}
