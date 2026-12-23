import type { Metadata } from 'next';
import { DashboardScreen } from '@/components/screens/DashboardScreen';

export const metadata: Metadata = { title: 'Progress · BRAINFORGE' };

export default function DashboardPage() {
  return (
    <main className="page">
      <h1 className="page-title">Progress</h1>
      <DashboardScreen />
    </main>
  );
}
