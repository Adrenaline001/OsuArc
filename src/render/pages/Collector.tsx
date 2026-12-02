import React from "react";
import { CollectorBrowser } from "../components/CollectorBrowser";
import { useStatus } from "../context/StatusProvider";

export const Collector = () => {
  const { online } = useStatus();

  if (!online) {
    return (
      <div className="glass-panel flex flex-col items-center justify-center py-16 text-center px-6">
        <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-400/20 flex items-center justify-center mb-4 text-red-400 text-xl font-bold">!</div>
        <h2 className="text-lg font-semibold text-white mb-1">Server offline</h2>
        <p className="text-sm text-slate-400">Cannot connect to the beatmap database server.</p>
      </div>
    );
  }

  return <CollectorBrowser />;
};
