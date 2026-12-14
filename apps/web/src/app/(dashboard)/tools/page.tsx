'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Globe,
  Activity,
  Route,
  MapPin,
  FileCode,
  Lock,
  CheckCircle2,
  Braces,
  Binary,
  Link as LinkIcon,
  Hash,
  KeyRound,
  Fingerprint,
  Clock,
  Regex,
  ShieldCheck,
  ShieldAlert,
  Shield,
  Stethoscope,
  FileCheck2,
  FileSearch,
  FileKey,
  Type,
  ArrowLeftRight,
  Search,
  Wrench,
} from 'lucide-react';
import { DEFAULT_TOOL_DEFINITIONS, type ToolCategory } from '@nimbus/shared';
import { usePageEntrance, useStaggerReveal } from '@/lib/gsap';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Globe,
  Activity,
  Route,
  MapPin,
  FileCode,
  Lock,
  CheckCircle2,
  Braces,
  Binary,
  Link: LinkIcon,
  Hash,
  KeyRound,
  Fingerprint,
  Clock,
  Regex,
  ShieldCheck,
  ShieldAlert,
  Shield,
  Stethoscope,
  FileCheck2,
  FileSearch,
  FileKey,
  Type,
  ArrowLeftRight,
};

const CATEGORIES: Array<{ id: 'all' | ToolCategory; label: string }> = [
  { id: 'all', label: 'All Tools' },
  { id: 'network', label: 'Network' },
  { id: 'developer', label: 'Developer' },
  { id: 'security', label: 'Security & Diagnostics' },
  { id: 'files', label: 'File Utilities' },
];

export default function ToolsDirectoryPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const [category, setCategory] = useState<'all' | ToolCategory>('all');
  const [query, setQuery] = useState('');

  usePageEntrance(pageRef, []);
  useStaggerReveal(pageRef, '.gsap-card', [category]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DEFAULT_TOOL_DEFINITIONS.filter((tool) => {
      if (category !== 'all' && tool.category !== category) return false;
      if (!q) return true;
      return (
        tool.name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  return (
    <div ref={pageRef} className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              className={`px-3 py-2 rounded-lg text-xs font-medium shrink-0 transition-colors min-h-[38px] ${
                category === c.id
                  ? 'bg-accent-primary/15 text-accent-primary border border-accent-primary/30'
                  : 'bg-bg-card text-text-secondary hover:text-text-primary border border-border-subtle'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter tools..."
            className="nimbus-input w-full pl-8 pr-3 py-2 text-xs"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((tool) => {
          const Icon = ICON_MAP[tool.icon] || Wrench;
          return (
            <Link
              key={tool.id}
              href={`/tools/${tool.id}`}
              className="nimbus-card gsap-card p-5 flex flex-col justify-between gap-4 hover:border-accent-primary/40"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="w-9 h-9 rounded-lg bg-accent-primary/12 text-accent-primary flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-bg-secondary text-text-muted">
                    {tool.category}
                  </span>
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-text-primary">{tool.name}</h3>
                  <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                    {tool.description}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px] text-text-muted pt-2 border-t border-border-subtle">
                <span>Mode: {tool.runsOn}</span>
                <span className="text-accent-primary font-medium">Open →</span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
