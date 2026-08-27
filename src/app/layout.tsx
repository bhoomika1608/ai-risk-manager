import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI Risk Manager',
  description: 'Risk intelligence, investigation and decision support for payment operations.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Dark is the default theme (Design.md §2); light is opted into with data-theme.
  return (
    <html lang="en">
      <body className="min-h-screen bg-base text-fg antialiased">{children}</body>
    </html>
  );
}
