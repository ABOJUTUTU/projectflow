import type { Metadata } from "next";
import "./globals.css";
import "./refined.css";

export const metadata: Metadata = {
  title: "ProjectFlow — Space to do your best work",
  description: "Your team's projects, plans and conversations, in one thoughtful workspace.",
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
    <html lang="en" suppressHydrationWarning>
      <head><link rel="preload" href="/fonts/plus-jakarta-sans-variable.ttf" as="font" type="font/ttf" crossOrigin="anonymous" /><script dangerouslySetInnerHTML={{ __html: `(()=>{let p='system';try{const s=localStorage.getItem('projectflow:appearance:v1');if(['light','dark','system'].includes(s))p=s}catch{}document.documentElement.dataset.appearance=p;document.documentElement.dataset.theme=p==='system'?(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'):p})()` }} /></head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
