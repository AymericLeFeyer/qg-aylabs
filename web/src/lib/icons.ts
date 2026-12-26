// Icône de métier de chaque agent (badge du personnage).
import { Film, ServerCog, Calculator, BarChart3, Radar, CookingPot, Gift, Ear, Volume2, Dumbbell, Bot, Mic, FileText, Tags, Mail, Sparkles, Phone, Clapperboard, PenLine, Scissors, Palette, Image, Megaphone, Briefcase, Scale, Handshake, Wrench, Rocket, Library, Lightbulb, ChefHat, HeartPulse, Gamepad2, Code2, FolderKanban, Plane, BookOpen, type LucideIcon } from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  ayko: Mic, standard: Phone, 'chef-video': Clapperboard, scenariste: Sparkles, redacteur: PenLine, referenceur: Tags, secretaire: Mail, scripts: FileText, montage: Scissors, animations: Palette, miniatures: Image,
  publication: Megaphone, 'chef-business': Briefcase, contrats: Scale, sponsors: Handshake, 'chef-infra': Wrench, deploiement: Rocket,
  archiviste: Library, domotique: Lightbulb, coach: Dumbbell, videothecaire: Film, bibliothecaire: BookOpen, cuisinier: CookingPot, intendant: Gift, veilleur: Radar, mecano: ServerCog, developpeur: Code2, 'chef-projet': FolderKanban, 'chef-tech': Wrench, 'chef-loisirs': Gamepad2, eclaireur: Radar, voyagiste: Plane, diffuseur: Megaphone, analyste: BarChart3, comptable: Calculator, transcripteur: Ear, interprete: Volume2, cuisine: ChefHat, perso: HeartPulse, loisirs: Gamepad2,
};
export const iconOf = (id: string): LucideIcon => ICONS[id] ?? Bot;
