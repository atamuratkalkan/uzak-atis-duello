import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Uzak Atış — Avcı ve 1v1 Düello",
  description: "Tarayıcıda üç harita ve üç tüfekle tek başına Avcı’ya karşı veya arkadaşınla oyna.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
