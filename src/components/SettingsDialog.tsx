import { useEffect, useState } from "react";
import {
  getAgentToken,
  getOwnerToken,
  getViewToken,
  setAgentToken,
  setOwnerToken,
  setViewToken,
} from "../lib/api";
import { X } from "lucide-react";

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [view, setView] = useState("");
  const [agent, setAgent] = useState("");
  const [owner, setOwner] = useState("");

  useEffect(() => {
    if (open) {
      setView(getViewToken());
      setAgent(getAgentToken());
      setOwner(getOwnerToken());
    }
  }, [open]);

  if (!open) return null;

  const fieldCls =
    "mt-1 h-8 w-full border border-line2 bg-bg px-2 text-xs text-fg outline-none placeholder:text-dim focus:border-acc";
  const labelCls = "mt-3 block text-[11px] font-semibold tracking-[0.1em] text-mut uppercase";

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
          Stored in this browser only (localStorage). Privilege hierarchy:{" "}
          <span className="text-fg">owner ⊃ agent ⊃ view</span> — a higher key works wherever a
          lower one is required.
        </p>
        <label className={`mt-4 ${labelCls}`}>View key (read-only)</label>
        <input
          type="password"
          value={view}
          onChange={(e) => setView(e.target.value)}
          placeholder="VIEW_API_KEY"
          className={fieldCls}
        />
        <label className={labelCls}>Agent key (trade + reads)</label>
        <input
          type="password"
          value={agent}
          onChange={(e) => setAgent(e.target.value)}
          placeholder="AGENT_API_KEY"
          className={fieldCls}
        />
        <label className={labelCls}>Owner key (deposits, resets + all)</label>
        <input
          type="password"
          value={owner}
          onChange={(e) => setOwner(e.target.value)}
          placeholder="OWNER_API_KEY"
          className={fieldCls}
        />
        <div className="mt-5 flex justify-between">
          <button
            onClick={() => {
              setViewToken("");
              setAgentToken("");
              setOwnerToken("");
              onClose();
            }}
            className="h-8 border border-line2 px-3 text-xs text-mut hover:border-down hover:text-down"
          >
            Clear all
          </button>
          <button
            onClick={() => {
              setViewToken(view.trim());
              setAgentToken(agent.trim());
              setOwnerToken(owner.trim());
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
