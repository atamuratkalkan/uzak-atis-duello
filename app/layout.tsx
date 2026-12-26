import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Uzak Atış — Avcı ve 1v1 Düello",
  description: "Tarayıcıda üç harita ve üç tüfekle tek başına Avcı’ya karşı veya arkadaşınla oyna.",
  icons: {
    icon: "https://atamuratkalkan.art/images/favicon/favicon-32.png?v=20260911d",
    shortcut: "https://atamuratkalkan.art/favicon.ico?v=20260911d",
    apple: "https://atamuratkalkan.art/apple-touch-icon.png?v=20260911d",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr">
      <head>
        {/* Redirect direct visits only. The portfolio embeds this same page. */}
        <script dangerouslySetInnerHTML={{ __html: `
          if (window.self === window.top && location.origin === "https://uzak-atis-duello-2026-12-20.atamuratkalkandsi.chatgpt.site") {
            const target = new URL("https://atamuratkalkan.art/duello/");
            const params = new URLSearchParams(location.search);
            for (const key of ["oda", "harita", "mod"]) {
              if (params.has(key)) target.searchParams.set(key, params.get(key));
            }
            location.replace(target.href);
          }
        ` }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
