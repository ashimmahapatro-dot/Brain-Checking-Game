import type { Metadata } from 'next';
import { SettingsScreen } from '@/components/screens/SettingsScreen';

export const metadata: Metadata = { title: 'Settings · BRAINFORGE' };

export default function SettingsPage() {
  return (
    <main className="page">
      <h1 className="page-title">Settings</h1>
      <SettingsScreen />
    </main>
  );
}
