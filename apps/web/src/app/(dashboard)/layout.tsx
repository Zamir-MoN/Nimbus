'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { useNimbus } from '@/components/providers/Providers';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, authLoading } = useNimbus();
  const router = useRouter();

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login');
    }
  }, [authLoading, user, router]);

  if (authLoading || !user) {
    return (
      <div className="min-h-screen bg-bg-primary flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-accent-primary border-t-transparent animate-spin" />
          <span className="text-xs text-text-muted">Loading NIMBUS...</span>
        </div>
      </div>
    );
  }

  return <AppShell>{children}</AppShell>;
}
