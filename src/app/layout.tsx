import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Navbar } from "@/components/navbar";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Token Bucket — Interactive Rate Limiter Lab",
  description:
    "A beginner-friendly, interactive visual guide to how the Token Bucket rate-limiting algorithm works.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body className="h-dvh w-screen overflow-hidden flex flex-col bg-slate-50 text-slate-900">
        <Navbar />
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
      </body>
    </html>
  );
}
