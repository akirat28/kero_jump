export const metadata = { title: 'ケロジャンプ' };

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#6ec6ff',
};

export default function RootLayout({ children }) {
  return <html lang="ja"><body>{children}</body></html>;
}
