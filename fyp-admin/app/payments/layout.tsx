import AdminSidebar from '@/components/AdminSidebar';
import type { ReactNode } from 'react';

export default function PaymentsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col lg:flex-row bg-slate-50 text-slate-900">
      <div className="lg:w-72 lg:shrink-0 lg:border-r lg:border-slate-200 lg:bg-white">
        <AdminSidebar />
      </div>
      <main className="min-w-0 flex-1 p-4 sm:p-8">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
