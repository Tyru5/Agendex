import { AgentIcon } from '../AgentIcon.tsx';
import { AgendexMark } from '../AgendexLogo.tsx';

/** Splits text into `.w` word units so line breaks can be measured and locked. */
export function Words({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\s+)/).map((part, i) => {
        if (!part) return null;
        if (/^\s+$/.test(part)) return part;
        return (
          // Words repeat ("token", "Add"), so position is the only stable key.
          // oxlint-disable-next-line react/no-array-index-key
          <span key={i} className="w">
            {part}
          </span>
        );
      })}
    </>
  );
}

/** Renders `backtick` spans as inline code. */
export function CodeText({ text }: { text: string }) {
  return (
    <>
      {text.split('`').map((part, i) =>
        // Odd segments sit between backticks; segment order is fixed.
        // oxlint-disable-next-line react/no-array-index-key
        i % 2 ? <code key={i}>{part}</code> : part,
      )}
    </>
  );
}

/** An agent icon set inline at cap height. */
export function Ico({ agent }: { agent: string }) {
  return (
    <span className="ico">
      <AgentIcon agent={agent} size={24} />
    </span>
  );
}

export function AgendexIco() {
  return (
    <span className="ico">
      <AgendexMark />
    </span>
  );
}
