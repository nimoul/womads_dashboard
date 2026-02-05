// NOTE: Uncomment these imports in your local/production environment.
// They are commented out here to prevent preview errors in this web container.
// import './globals.css'
// import { Inter } from 'next/font/google'

// const inter = Inter({ subsets: ['latin'] })
const inter = { className: 'font-sans' } // Fallback for preview

export const metadata = {
  title: 'Womads',
  description: 'Marketing Overview Dashboard',
  icons: {
    // Standard favicons (using the files you have in public/)
    icon: [
      { url: '/favicon.ico' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
    ],
    // Apple Touch Icon for iOS Home Screen
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  // iOS Web App configuration
  appleWebApp: {
    title: 'Womads',
    statusBarStyle: 'default',
    capable: true, // This is often required for the icon to stick properly in standalone mode
  },
}

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className={inter.className}>{children}</body>
    </html>
  )
}
