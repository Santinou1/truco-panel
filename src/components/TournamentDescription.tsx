import { lazy, memo, Suspense, type ReactNode } from "react";
import type { Components } from "react-markdown";
import "./tournament-description.css";

const Markdown = lazy(() => import("react-markdown"));
const emojiStart = /^\p{Extended_Pictographic}/u;

function Heading({ children }: { children?: ReactNode }) {
  return <h3>{children}</h3>;
}

// Keep the announcement below the prize heading. Links and images are text only.
const components: Components = {
  h1: Heading,
  h2: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
  a: ({ children }) => <>{children}</>,
  img: ({ alt }) => <>{alt}</>,
  // Markdown also emits a newline after each hard break. CSS preserves it.
  br: () => null,
  p({ node, children }) {
    const first = node?.children[0];
    const bullet = first?.type === "text" && emojiStart.test(first.value);
    return <p className={bullet ? "emoji-line" : undefined}>{children}</p>;
  },
};

function announcementLines(source: string) {
  if (!emojiStart.test(source)) return source;
  // Announcements pasted from chat may have escaped bold or lack line breaks.
  let text = source.replace(/\\\*\\\*(.+?)\\\*\\\*/g, "**$1**");
  if (!/[\r\n]/.test(text)) {
    text = text
      .replace(/ +(?=\p{Extended_Pictographic}\uFE0F? +\S)/gu, "\n")
      .replace(/\. +(?=¡)/g, ".\n\n");
  }
  return text.replace(/([^\n])\r?\n(?=\p{Extended_Pictographic})/gu, "$1\n\n");
}

export const TournamentDescription = memo(function TournamentDescription({
  description,
}: {
  description: string;
}) {
  const source = description.trim();
  if (!source) return null;
  return (
    <div className="tournament-description">
      <Suspense fallback={null}>
        <Markdown components={components}>{announcementLines(source)}</Markdown>
      </Suspense>
    </div>
  );
});
