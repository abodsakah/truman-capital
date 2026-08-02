import { useState } from "react";
import { KeyRound } from "lucide-react";
import { setViewToken } from "../lib/api";

/** Inline prompt shown when the API answers 401 — lets the human paste a read token. */
export function TokenPrompt({ message }: { message?: string }) {
  const [value, setValue] = useState("");
  return (
    <div className="mx-auto mt-16 w-full max-w-md border border-line bg-panel p-5">
      <div className="flex items-center gap-2 text-fg">
        <KeyRound size={16} className="text-acc" />
        <h2 className="text-sm font-semibold">Enter your access token</h2>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-mut">
        {message ??
          "The API rejected the request (401). Paste a view token to enable read-only monitoring, or open the settings gear to manage both tokens."}
      </p>
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) setViewToken(value.trim());
        }}
      >
        <input
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="View token"
          autoFocus
          className="h-8 flex-1 border border-line2 bg-bg px-2 text-xs text-fg outline-none placeholder:text-dim focus:border-acc"
        />
        <button
          type="submit"
          className="h-8 border border-line2 bg-panel2 px-3 text-xs font-medium text-fg hover:border-acc hover:text-acc"
        >
          Save token
        </button>
      </form>
    </div>
  );
}
