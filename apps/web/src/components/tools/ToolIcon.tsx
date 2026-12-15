import React from 'react';
import {
  SearchCheck,
  Radar,
  Network,
  MailSearch,
  UserSearch,
  Bot,
  History,
  Cpu,
  Phone,
  Coins,
  ShieldAlert,
  ExternalLink,
  MapPin,
  Search,
  BookOpen,
  FileSearch,
  FileKey,
  Type,
  ArrowLeftRight,
  Wrench,
} from 'lucide-react';
import type { ToolCategory } from '@nimbus/shared';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  SearchCheck,
  Radar,
  Network,
  MailSearch,
  UserSearch,
  Bot,
  History,
  Cpu,
  Phone,
  Coins,
  ShieldAlert,
  ExternalLink,
  MapPin,
  Search,
  BookOpen,
  FileSearch,
  FileKey,
  Type,
  ArrowLeftRight,
};

export function ToolIconBadge({
  icon,
  category,
  size = 'md',
}: {
  icon: string;
  category: ToolCategory;
  size?: 'sm' | 'md' | 'lg';
}) {
  const Icon = ICON_MAP[icon] || Wrench;
  const dims =
    size === 'lg' ? 'w-11 h-11 rounded-xl' : size === 'sm' ? 'w-7 h-7 rounded-md' : 'w-9 h-9 rounded-lg';
  const iconDims = size === 'lg' ? 'w-5 h-5' : size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  const colorClass =
    category === 'files'
      ? 'bg-accent-secondary/12 text-accent-secondary border-accent-secondary/25'
      : 'bg-accent-primary/12 text-accent-primary border-accent-primary/25';

  return (
    <div className={`${dims} ${colorClass} border flex items-center justify-center shrink-0`}>
      <Icon className={iconDims} />
    </div>
  );
}
