/**
 * Root Layout
 * ============
 * Wraps the entire app with:
 *   - Google Fonts (Geist Sans + Geist Mono)
 *   - AuthProvider (Firebase auth state available everywhere)
 *   - Global CSS (our dark trading terminal theme)
 *
 * NOTE: layout.js is a Server Component by default, but AuthProvider
 * is a Client Component. Next.js handles this boundary automatically —
 * the layout itself stays on the server, AuthProvider runs on the client.
 */

import { Geist, Geist_Mono } from "next/font/google";
import { AuthProvider } from "@/context/AuthContext";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata = {
  title: "StockGame — Virtual NSE Trading",
  description:
    "Real-time virtual stock trading game with live NSE prices. Compete with friends using ₹1,00,000 virtual money.",
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
