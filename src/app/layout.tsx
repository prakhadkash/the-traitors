import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Traitors · Office Edition",
  description: "A phase machine, a secret ballot box, and a visibility-filtered log.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
