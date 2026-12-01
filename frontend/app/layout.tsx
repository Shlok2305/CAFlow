import type { Metadata } from "next";
import type { ReactNode } from "react";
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
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col"><ThemeInitializer/><AuthProvider>{children}</AuthProvider></body>
    </html>
  );
}
