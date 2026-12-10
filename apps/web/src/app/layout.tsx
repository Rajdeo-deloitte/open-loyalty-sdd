import type { Metadata } from 'next';
import './styles.css';

export const metadata: Metadata = {
  title: 'OpenLoyalty',
  description: 'Local OpenLoyalty member and program administration demo',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
