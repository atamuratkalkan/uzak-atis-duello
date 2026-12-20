import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Uzak Atış — 1v1 Keskin Nişancı Düellosu",
  description: "Üç harita, üç tüfek ve gerçekçi mermi fiziğiyle iki kişilik tarayıcı düellosu.",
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
