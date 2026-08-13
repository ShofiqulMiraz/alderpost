import type { Metadata } from "next";
import "./globals.css";

const TITLE = "Alderpost Support Assistant";
const DESCRIPTION =
  "A retrieval-augmented support assistant answering questions from a fictional product's help documentation.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  // Shown when the demo link is pasted into a chat or DM, which is how it
  // actually gets shared.
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    type: "website",
  },
  // The demo is meant to be opened from a link that was handed to someone, not
  // found in search. Keeping crawlers out also keeps drive-by bot traffic off
  // an endpoint backed by a personal API key.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-slate-50 text-slate-900 antialiased dark:bg-slate-950 dark:text-slate-100">
        {children}
      </body>
    </html>
  );
}
