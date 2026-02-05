import './globals.css'
import { Inter } from 'next/font/google'

const inter = Inter({ subsets: ['latin'] })

export const metadata = {
  title: 'Womads',
  description: 'Marketing Overview Dashboard',
  icons: {
    icon: '/favicon.ico',
    apple: '/apple-touch-icon.png', // Upload your iPhone icon with this name
  },
}

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className={inter.className}>{children}</body>
    </html>
  )
}
