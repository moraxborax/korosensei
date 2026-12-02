"use client";

import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";

const WhiteboardWorkspace = dynamic(
  () =>
    import("@/components/WhiteboardWorkspace").then(
      (mod) => mod.WhiteboardWorkspace,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-50 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-300">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" />
        Loading Korosensei whiteboard...
      </div>
    ),
  },
);

export function WorkspaceClient() {
  return <WhiteboardWorkspace />;
}
