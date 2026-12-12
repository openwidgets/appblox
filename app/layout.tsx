import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "AppBlox — Build, discover and use apps", description: "An AI-native app ecosystem built around user-controlled data and privacy." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
