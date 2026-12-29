import type { Metadata } from "next";
import "@fontsource/ibm-plex-mono/600.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Карта виз",
  description: "Визовые режимы для граждан РФ: туризм, въездные визы",
  icons: { icon: "data:," },
};

// Тема из прошлого визита, иначе как в системе. Работает до отрисовки, чтобы страница не мигала
const THEME = `(() => {
  let theme = null;
  try { theme = localStorage.getItem("theme"); } catch {}
  document.documentElement.dataset.theme = theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
