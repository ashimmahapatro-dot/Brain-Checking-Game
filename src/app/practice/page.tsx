import type { Metadata } from 'next';
import { TrainingScreen } from '@/components/screens/TrainingScreen';

export const metadata: Metadata = { title: 'Practice · BRAINFORGE' };

export default function PracticePage() {
  return (
    <main className="page">
      <h1 className="page-title">Practice</h1>
      <TrainingScreen mode="practice" />
    </main>
  );
}
