import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import { AppProvider } from "@/lib/AppProvider";
import CallProvider from "./_components/calls/CallProvider";
import ProfileGate from "./_components/profile/ProfileGate";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata = {
  title: "Vitality",
  description:
    "Vitality is a healthcare community where members connect with professionals, share knowledge, and manage their health information.",
  applicationName: "Vitality",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Vitality",
    statusBarStyle: "default",
  },
  icons: {
    icon: "/vitality-icon-192.png",
    shortcut: "/vitality-icon-192.png",
    apple: "/apple-touch-icon.png",
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("theme");if(t==="dark"||t==="light"){document.documentElement.dataset.theme=t;}else if(window.matchMedia("(prefers-color-scheme: dark)").matches){document.documentElement.dataset.theme="dark";}}catch(e){}})();`;

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      dir="ltr"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: Static inline script prevents dark-mode flash before hydration. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <AppProvider>
          <CallProvider>{children}</CallProvider>
          <Suspense fallback={null}>
            <ProfileGate />
          </Suspense>
        </AppProvider>
      </body>
    </html>
  );
}
