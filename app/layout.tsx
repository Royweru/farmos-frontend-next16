import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FarmOS",
  description: "Simple daily control for improved kienyeji",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
