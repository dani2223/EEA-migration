import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Карта виз",
  description: "Визовые режимы для граждан РФ: туризм, въездные визы",
  icons: { icon: "data:," },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
