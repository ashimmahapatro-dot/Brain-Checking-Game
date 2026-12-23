import type { Metadata } from 'next';
import { AssessmentScreen } from '@/components/screens/AssessmentScreen';

export const metadata: Metadata = { title: 'Assessment · BRAINFORGE' };

export default function AssessmentPage() {
  return (
    <main className="page">
      <h1 className="page-title">Assessment</h1>
      <AssessmentScreen />
    </main>
  );
}
