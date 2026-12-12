import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import { STORAGE_KEY } from "./components/display-options";
import { RefreshOnFocus } from "./components/RefreshOnFocus";
import { SiteFooter, SiteHeader } from "./components/SiteHeader";
import { themeColor } from "./theme-color";
import "./tokens.css";
import "./globals.css";

// Runs before first paint so the stored theme and density apply with no flash.
// Mirrors parseOptions/optionAttributes in components/display-options.ts.
const PRE_PAINT = `try{var d=JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)})||"{}")||{},e=document.documentElement;
e.setAttribute("data-theme",d.theme==="light"||d.theme==="dark"?d.theme:"system");
e.setAttribute("data-density",d.density==="compact"?"compact":"comfortable");
e.setAttribute("data-authors",d.authors===false?"off":"on");
e.setAttribute("data-reasons",d.reasons===true?"open":"closed")}catch(_){}`;

// Self-hosted at build time by next/font. Each sets a CSS variable that the font stacks in tokens.css
// read first, followed by system fallbacks.
const display = Space_Grotesk({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-space-grotesk", display: "swap" });
const body = Inter({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-inter", display: "swap" });
const label = JetBrains_Mono({ subsets: ["latin"], weight: ["400"], variable: "--font-jetbrains-mono", display: "swap" });
const fontVariables = [display.variable, body.variable, label.variable].join(" ");

export const metadata: Metadata = {
  title: "Radar",
  description: "A weekly research briefing for builders.",
  appleWebApp: { capable: true, title: "Radar", statusBarStyle: "black-translucent" },
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = { themeColor: themeColor() };

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRE_PAINT }} />
      </head>
      <body>
        <a className="skip-link" href="#content">
          Skip to content
        </a>
        <SiteHeader />
        <div id="content">{children}</div>
        <SiteFooter />
        <RefreshOnFocus />
      </body>
    </html>
  );
}
