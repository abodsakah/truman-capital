import { useEffect, useState } from "react";
import { getAgentToken, getViewToken, setAgentToken, setViewToken } from "../lib/api";
import { X } from "lucide-react";

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [view, setView] = useState("");
  const [agent, setAgent] = useState("");

  useEffect(() => {
    if (open) {
      setView(getViewToken());
      setAgent(getAgentToken());
    }
  }, [open]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-24"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md border border-line2 bg-panel p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-fg">Access tokens</h2>
          <button onClick={onClose} className="text-mut hover:text-fg" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-mut">
          Stored in this browser only (localStorage). The <span className="text-fg">view token</span>{" "}
          enables read-only monitoring; the <span className="text-fg">agent token</span> additionally
          enables deposits and manual trades.
        </p>
        <label className="mt-4 block text-[11px] font-semibold tracking-[0.1em] text-mut uppercase">
          View token (read-only)
        </label>
        <input
          type="password"
          value={view}
          onChange={(e) => setView(e.target.value)}
          placeholder="VIEW_API_KEY"
          className="mt-1 h-8 w-full border border-line2 bg-bg px-2 text-xs text-fg outline-none placeholder:text-dim focus:border-acc"
        />
        <label className="mt-3 block text-[11px] font-semibold tracking-[0.1em] text-mut uppercase">
          Agent token (trade + deposit)
        </label>
        <input
          type="password"
          value={agent}
          onChange={(e) => setAgent(e.target.value)}
          placeholder="AGENT_API_KEY"
          className="mt-1 h-8 w-full border border-line2 bg-bg px-2 text-xs text-fg outline-none placeholder:text-dim focus:border-acc"
        />
        <div className="mt-5 flex justify-between">
          <button
            onClick={() => {
              setViewToken("");
              setAgentToken("");
              onClose();
            }}
            className="h-8 border border-line2 px-3 text-xs text-mut hover:border-down hover:text-down"
          >
            Clear both
          </button>
          <button
            onClick={() => {
              setViewToken(view.trim());
              setAgentToken(agent.trim());
              onClose();
            }}
            className="h-8 border border-line2 bg-panel2 px-4 text-xs font-medium text-fg hover:border-acc hover:text-acc"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
