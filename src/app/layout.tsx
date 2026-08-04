import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Send Bis",
  description: "Plataforma de disparo em massa com a API oficial do WhatsApp Business",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
