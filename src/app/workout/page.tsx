import type { Metadata } from 'next';
import { TrainingScreen } from '@/components/screens/TrainingScreen';

export const metadata: Metadata = { title: 'Daily workout · BRAINFORGE' };

export default function WorkoutPage() {
  return (
    <main className="page">
      <h1 className="page-title">Workout</h1>
      <TrainingScreen mode="workout" />
    </main>
  );
}
