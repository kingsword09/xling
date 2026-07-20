import type { SettingsUiToolId } from "@/domain/types.ts";

export interface AgentIconProps {
  tool: SettingsUiToolId;
  className?: string;
}

function AgentMark({ tool }: Pick<AgentIconProps, "tool">) {
  switch (tool) {
    case "claude":
      return (
        <path d="M12 3v18M3 12h18M5.64 5.64l12.72 12.72M18.36 5.64 5.64 18.36" />
      );
    case "codex":
      return (
        <>
          <path d="m12 3 7 4v8l-7 4-7-4V7l7-4Z" />
          <path d="m8.4 9.1 3.6-2 3.6 2v4L12 15.2l-3.6-2.1v-4Z" />
        </>
      );
    case "pi":
      return (
        <path d="M5 7.5h14M8.5 7.5c0 5-.8 8.3-3 10M15.5 7.5v6.8c0 2 .9 3.2 3 3.2" />
      );
    case "zcode":
      return (
        <>
          <path d="M7 7h10L7 17h10" />
          <path d="m4 9-2 3 2 3M20 9l2 3-2 3" />
        </>
      );
    case "droid":
      return (
        <>
          <path d="M7 8.5h10a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3Z" />
          <path d="M12 5v3.5M9 13h.01M15 13h.01M8.5 16h7" />
        </>
      );
  }
}

export function AgentIcon({ tool, className = "" }: AgentIconProps) {
  return (
    <span
      className={`settings-agent-icon settings-agent-icon--${tool}${className ? ` ${className}` : ""}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" focusable="false">
        <AgentMark tool={tool} />
      </svg>
    </span>
  );
}
