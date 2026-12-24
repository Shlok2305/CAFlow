import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Geist, Geist_Mono } from "next/font/google";
const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });
import "./globals.css";
import "./design.css";
import { AuthProvider } from "@/components/AuthProvider";
import ThemeInitializer from "@/components/ThemeInitializer";

export const metadata: Metadata = {
  title: "CAFlow",
  description: "CAFlow - Financial management application for small retail businesses",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" className={`${geist.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col"><ThemeInitializer/><AuthProvider>{children}</AuthProvider></body>
    </html>
  );
}
