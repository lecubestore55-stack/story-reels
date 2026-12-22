import "./globals.css";
import type { ReactNode } from "react";
import { LogoutButton } from "./ui";
import { AccountCard, Tabs, ThemeToggle } from "./nav";
import { I18n, LangSelect } from "./i18n";
import { currentLang } from "@/lib/lang";
import { AlertCenter } from "./alerts";
import { GuideVideoBanner } from "./guideVideo";

export const metadata = { title: "Reelmaker by Amine", description: "AI recipe reels: plan, image, video, voice and posting" };

// Set the saved theme before the page paints, so there is no flash.
const themeScript = `try{var t=localStorage.getItem("theme");if(!t)t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";document.documentElement.dataset.theme=t}catch(e){}`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const lang = await currentLang();
  return (
    <html lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} data-theme="dark" suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <I18n lang={lang}>
          <header className="topbar">
            <a className="brand" href="/"><span className="logo">▶</span><span className="brand-text"><span className="brand-name">Reelmaker</span><span className="brand-by">by Amine</span></span></a>
            <Tabs />
            <div className="tools">
              <AccountCard />
              <LangSelect />
              <ThemeToggle />
              <LogoutButton />
            </div>
          </header>
          <main className="wrap"><GuideVideoBanner />{children}</main>
          <AlertCenter />
        </I18n>
      </body>
    </html>
  );
}
