import {
  Archive, ArrowDown, ArrowUp, Briefcase, Building2, CalendarCheck, CalendarDays, Check, ChevronDown, ChevronRight, ChevronsUpDown, CircleAlert, CircleDashed, CircleDot, CircleCheck, CircleSlash,
  ClipboardList, Columns3, Contact, Copy, Download, FileUp, Flag, Handshake, House, Layers, Link2, List, LogOut, Mail, Plus, Rocket, Search, Send, Settings,
  ShieldCheck, Star, Trash2, Trophy, Upload, Users, X, GraduationCap, Lightbulb, Globe, Target, Megaphone, BookOpen, Inbox, ScrollText, ExternalLink, Gauge, Timer,
} from 'lucide-preact';

export const SPACE_ICONS: Record<string, any> = {
  rocket: Rocket, 'building-2': Building2, contact: Contact, handshake: Handshake, 'calendar-check': CalendarCheck, briefcase: Briefcase, mail: Mail,
  trophy: Trophy, layers: Layers, 'graduation-cap': GraduationCap, lightbulb: Lightbulb, globe: Globe, target: Target, megaphone: Megaphone,
  'book-open': BookOpen, inbox: Inbox, flag: Flag, star: Star, users: Users, 'clipboard-list': ClipboardList,
};
export const STAGE_ICON = { open: CircleDashed, active: CircleDot, done: CircleCheck, closed: CircleSlash } as const;

export function SpaceIcon({ icon, color, size = 16 }: { icon: string; color: string; size?: number }) {
  const I = SPACE_ICONS[icon] || Layers;
  return <span class={`space-glyph c-${color}`} style={{ width: size + 8, height: size + 8 }}><I size={size} strokeWidth={2} /></span>;
}

export {
  Archive, ArrowDown, ArrowUp, CalendarDays, Check, ChevronDown, ChevronRight, ChevronsUpDown, CircleAlert, Columns3, Copy, Download, FileUp, House, Link2, List, LogOut, Mail, Plus, Search, Send, Settings,
  ShieldCheck, Trash2, Upload, Users, X, ScrollText, ExternalLink, Gauge, Timer, Layers, Globe,
  Rocket, Building2, BookOpen, Target, Trophy, ClipboardList, Briefcase, Handshake, Contact, Inbox, Star, Flag,
};
export { ArrowLeft, Ticket, QrCode, GripVertical, Eye, Pencil, Activity, UserPlus, CircleCheck, Filter, MapPin, Clock } from 'lucide-preact';
