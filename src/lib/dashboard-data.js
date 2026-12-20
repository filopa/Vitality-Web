import {
  Ambulance,
  ArrowRight,
  Bell,
  Brain,
  ChevronRight,
  ClipboardPlus,
  Droplet,
  FileText,
  HeartHandshake,
  HeartPulse,
  Home,
  LayoutGrid,
  MessageCircleText,
  Pill,
  ScanFace,
  Search,
  Star,
  Stethoscope,
  TestTube,
  User,
} from "lucide-react";

export const ICONS = {
  bell: Bell,
  search: Search,
  star: Star,
  ambulance: Ambulance,
  chevronRight: ChevronRight,
  consult: HeartHandshake,
  arrowRight: ArrowRight,
  hydration: Droplet,
  medication: Pill,
};

export const SPECIALTIES = [
  {
    slug: "general",
    label: "General",
    Icon: LayoutGrid,
  },
  {
    slug: "cardiology",
    label: "Cardiology",
    Icon: HeartPulse,
  },
  { slug: "dermatology", label: "Dermatology", Icon: ScanFace },
  { slug: "neurology", label: "Neurology", Icon: Brain },
];

export const SHORTCUTS = [
  {
    label: "Prescriptions",
    href: "/prescriptions",
    Icon: FileText,
    tint: "bg-primary/10 text-primary",
  },
  {
    label: "Find Labs",
    href: "/labs",
    Icon: TestTube,
    tint: "bg-fuchsia-700/10 text-fuchsia-700",
  },
];

// Routes are assumptions: rename to match your app.

export const NAV_ITEMS = [
  { label: "Home", href: "/home", icon: Home },
  { label: "Doctors", href: "/doctors", icon: Stethoscope },
  { label: "Records", href: "/records", icon: ClipboardPlus },
  { label: "Profile", href: "/profile", icon: User },
];
export const CHAT_ITEM = {
  label: "Chat",
  href: "/chat",
  icon: MessageCircleText,
};
