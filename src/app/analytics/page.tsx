import type { Metadata } from 'next';
import { AnalyticsScreen } from '@/components/screens/AnalyticsScreen';

export const metadata: Metadata = { title: 'Analytics · BRAINFORGE' };

export default function AnalyticsPage() {
  return (
    <main className="page">
      <h1 className="page-title">Analytics</h1>
      <AnalyticsScreen />
    </main>
  );
}
