import React, { useState } from "react";
import { Globe, Lock, Plus, ShieldCheck, Terminal } from "lucide-react";
import { addWhitelistDomain } from "../lib/ipc";
import { DashboardSnapshot } from "../types/focusvault";
import { AmberWarningModal } from "./AmberWarningModal";

interface WhitelistViewProps {
  snapshot: DashboardSnapshot;
  onRefresh: () => Promise<void>;
}

export const WhitelistView: React.FC<WhitelistViewProps> = ({
  snapshot,
  onRefresh,
}) => {
  const [domain, setDomain] = useState("");
  const [category, setCategory] = useState("Lecture & Notes");
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [pendingDomain, setPendingDomain] = useState<{
    domain: string;
    category: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleRequestAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!domain.trim()) return;
    setFeedback(null);
    setPendingDomain({
      domain: domain.trim(),
      category: category.trim() || "Lecture & Notes",
    });
  };

  const handleConfirmAdd = async () => {
    if (!pendingDomain) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const msg = await addWhitelistDomain(
        pendingDomain.domain,
        pendingDomain.category
      );
      setDomain("");
      setFeedback({ type: "ok", text: msg });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: String(err) });
    } finally {
      setSubmitting(false);
      setPendingDomain(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            Allowed Websites (Strict Whitelist)
          </h1>
          <p className="text-xs text-stone-400">
            All other HTTP/HTTPS/QUIC domains across Brave, Chrome, Edge &amp; Firefox are dropped during study hours
          </p>
        </div>

        <span className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-400/35 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5" />
          Strict Whitelist Active
        </span>
      </div>

      {/* Add Domain Form */}
      <form
        onSubmit={handleRequestAdd}
        className="glass-panel rounded-2xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
      >
        <div className="md:col-span-6 space-y-1">
          <label className="text-[11px] font-medium text-stone-300">
            Domain or Wildcard Pattern
          </label>
          <input
            type="text"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="e.g. ncert.nic.in or *.khanacademy.org"
            className="w-full px-3 py-2 rounded-xl text-xs bg-stone-950/75 border border-white/10 text-white placeholder:text-stone-500 focus:outline-none focus:border-amber-400/50 font-mono"
          />
        </div>

        <div className="md:col-span-4 space-y-1">
          <label className="text-[11px] font-medium text-stone-300">
            Category Label
          </label>
          <input
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="e.g. Reference / Mock Tests"
            className="w-full px-3 py-2 rounded-xl text-xs bg-stone-950/75 border border-white/10 text-white placeholder:text-stone-500 focus:outline-none focus:border-amber-400/50"
          />
        </div>

        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2 px-3 rounded-xl text-xs font-bold text-[#0b0a08] bg-gradient-to-r from-amber-300 via-amber-400 to-orange-500 hover:from-amber-200 hover:to-orange-400 flex items-center justify-center gap-1.5 transition disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Domain
          </button>
        </div>
      </form>

      {feedback && (
        <div
          className={`glass-panel rounded-xl px-4 py-2.5 text-xs ${
            feedback.type === "ok"
              ? "border-amber-400/40 text-amber-200"
              : "border-rose-400/40 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Whitelist Table — ZERO quick delete buttons */}
      <div className="glass-panel rounded-2xl p-4">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-[10px] font-semibold tracking-[0.1em] text-stone-400 uppercase">
                <th className="py-2 pr-3">Domain Pattern</th>
                <th className="py-2 pr-3">Category</th>
                <th className="py-2 pr-3">Added</th>
                <th className="py-2 text-right">Protection</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {snapshot.whitelist.map((entry) => (
                <tr key={entry.domain} className="hover:bg-amber-500/[0.04]">
                  <td className="py-2.5 pr-3 font-mono text-amber-200 flex items-center gap-2">
                    <Globe className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    {entry.domain}
                  </td>
                  <td className="py-2.5 pr-3 text-stone-300">{entry.category}</td>
                  <td className="py-2.5 pr-3 text-stone-400 tabular-nums">
                    {entry.added_at}
                  </td>
                  <td className="py-2.5 text-right">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-stone-900/90 text-amber-200 border border-amber-400/25">
                      <Lock className="w-3 h-3 text-amber-400" />
                      SEALED (15m CLI Unlock)
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Elevated CLI Unlock Explanation */}
      <div className="glass-panel-subtle rounded-2xl p-4 flex items-start gap-3">
        <Terminal className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
        <div className="text-[11px] text-stone-400 leading-relaxed">
          <strong className="text-stone-200">Anti-Tamper Removal Policy:</strong>{" "}
          Once whitelisted, domains cannot be deleted from the UI. Outside a study
          window, open an <strong className="text-stone-200">Elevated Administrator</strong>{" "}
          prompt and run{" "}
          <code className="px-1.5 py-0.5 rounded bg-stone-950 text-amber-300 font-mono">
            AppBlocker.exe ctl wait-and-unlock --type website --target example.com
          </code>{" "}
          to begin the mandatory 15-minute cooldown.
        </div>
      </div>

      <AmberWarningModal
        open={Boolean(pendingDomain)}
        title={`Seal ${pendingDomain?.domain ?? "Domain"} to Whitelist?`}
        description={`Adding "${pendingDomain?.domain ?? ""}" locks it permanently in the Allowed Websites list.`}
        bulletNotes={[
          "Do at your own risk: there is no quick-remove button in the UI once a domain is added.",
          "Removing it later requires an Elevated Administrator prompt + 15-minute cooldown outside study hours.",
          "Outside scheduled study windows, all websites work normally anyway.",
        ]}
        confirmLabel="Add & Seal Domain"
        busy={submitting}
        onConfirm={() => void handleConfirmAdd()}
        onCancel={() => setPendingDomain(null)}
      />
    </div>
  );
};
