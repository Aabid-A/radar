import type { Metadata } from "next";
import type { ReactNode } from "react";
import { STORAGE_KEY } from "./components/display-options";
import { SiteFooter, SiteHeader } from "./components/SiteHeader";
import "./tokens.css";
import "./globals.css";

// Runs before first paint so the stored theme and density apply with no flash.
// Mirrors parseOptions/optionAttributes in components/display-options.ts.
const PRE_PAINT = `try{var d=JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)})||"{}")||{},e=document.documentElement;
e.setAttribute("data-theme",d.theme==="light"||d.theme==="dark"?d.theme:"system");
e.setAttribute("data-density",d.density==="compact"?"compact":"comfortable");
e.setAttribute("data-authors",d.authors===false?"off":"on");
e.setAttribute("data-reasons",d.reasons===true?"open":"closed")}catch(_){}`;

export const metadata: Metadata = {
  title: "Radar",
  description: "A weekly research briefing for builders.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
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
      </body>
    </html>
  );
}
