import {
  BookOpen,
  Building2,
  Calendar,
  CreditCard,
  Database,
  FileText,
  Image,
  Inbox,
  Package,
  Plane,
  Receipt,
  Settings2,
  ShoppingCart,
  Tag,
  Users,
  type LucideIcon,
} from 'lucide-react';

/** Data types come from the site, so the icon is guessed from the key. First match wins. */
const RULES: [RegExp, LucideIcon][] = [
  [/setting|option|config/, Settings2],
  [/payment|transaction|ledger|expense|invoice/, CreditCard],
  [/receipt|voucher/, Receipt],
  [/inquir|enquir|message|contact|lead|comment|ticket/, Inbox],
  [/pilgrim|customer|user|member|student|people|person|staff|author|team/, Users],
  [/group|departure|flight|trip|tour|travel/, Plane],
  [/package|product|item/, Package],
  [/order|cart|sale/, ShoppingCart],
  [/event|booking|appointment|schedule/, Calendar],
  [/book|course|lesson|library/, BookOpen],
  [/agenc|compan|branch|office|hotel|propert/, Building2],
  [/media|photo|image|galler|attachment/, Image],
  [/categor|tag|term|taxonom/, Tag],
  [/post|page|article|news|doc/, FileText],
];

export const entityIcon = (key: string): LucideIcon => RULES.find(([re]) => re.test(key.toLowerCase()))?.[1] ?? Database;
