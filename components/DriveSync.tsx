"use client";

import React, { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";
import { FOLDER_MIME, TreeChange } from "@/lib/library";

interface Preview {
  token: string;
  counts: Record<TreeChange["kind"], number>;
  changes: TreeChange[];
  total: number;
  largeRemoval: boolean;
}

const KINDS: { kind: TreeChange["kind"]; className: string }[] = [
  { kind: "removed", className: "bg-red-100 text-red-800" },
  { kind: "added", className: "bg-green-100 text-green-800" },
  { kind: "moved", className: "bg-blue-100 text-blue-800" },
  { kind: "renamed", className: "bg-amber-100 text-amber-800" },
  { kind: "changed", className: "bg-purple-100 text-purple-800" },
];

export function DriveSync() {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"check" | "publish" | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [rootFolders, setRootFolders] = useState<
    { id: string; name: string }[] | null
  >(null);
  const [addRoot, setAddRoot] = useState("");

  const call = async (publish?: string) => {
    setBusy(publish ? "publish" : "check");
    try {
      const res = await fetch("/api/content-manager/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          addRoots: addRoot ? [addRoot] : [],
          publish,
          confirmRemovals: confirmed,
        }),
      });
      const data = await res.json();
      if (data.token) {
        setPreview(data);
        setConfirmed(false);
      }
      if (!res.ok) throw new Error(data.error);
      if (publish) {
        setPreview(null);
        setAddRoot("");
        toast.success("Published. The site updates within about 5 minutes.");
      }
    } catch (error) {
      toast.error(
        error instanceof Error && error.message ? error.message : "Sync failed",
      );
    } finally {
      setBusy(null);
    }
  };

  const loadRootFolders = async () => {
    try {
      const res = await fetch("/api/content-manager/root-files");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setRootFolders(
        data.files.filter((f: any) => f.mimeType === FOLDER_MIME),
      );
    } catch {
      toast.error("Failed to load Drive folders");
    }
  };

  return (
    <Card className="border-blue-200 bg-white shadow-sm">
      <CardHeader>
        <CardTitle>Sync from Drive</CardTitle>
        <p className="text-sm text-slate-600">
          Use this after adding, moving or renaming files directly in Google
          Drive. Nothing goes live until you publish.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => call()}
            disabled={busy !== null}
            className="gap-2"
          >
            {busy === "check" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {busy === "check" ? "Checking Drive..." : "Check for changes"}
          </Button>
          {rootFolders ? (
            <select
              aria-label="New top-level folder to publish"
              className="h-9 rounded-md border px-2 text-sm"
              value={addRoot}
              disabled={busy !== null}
              onChange={(e) => {
                setAddRoot(e.target.value);
                setPreview(null);
              }}
            >
              <option value="">No new top-level folder</option>
              {rootFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          ) : (
            <Button variant="outline" onClick={loadRootFolders}>
              Add a new year folder
            </Button>
          )}
        </div>

        {preview && preview.total === 0 && (
          <p className="text-sm text-green-700">
            The site already matches Drive.
          </p>
        )}

        {preview && preview.total > 0 && (
          <>
            <div className="flex flex-wrap gap-2">
              {KINDS.filter((k) => preview.counts[k.kind] > 0).map((k) => (
                <Badge key={k.kind} className={k.className}>
                  {preview.counts[k.kind]} {k.kind}
                </Badge>
              ))}
            </div>
            <ul className="max-h-96 divide-y overflow-auto rounded-md border text-sm">
              {KINDS.flatMap((k) =>
                preview.changes
                  .filter((c) => c.kind === k.kind)
                  .map((c, i) => (
                    <li key={`${k.kind}-${i}`} className="flex gap-2 p-2">
                      <Badge className={k.className}>{k.kind}</Badge>
                      <span className="min-w-0 break-words">
                        {c.path}
                        {c.folder && " (folder)"}
                        {c.from && (
                          <span className="block text-xs text-slate-500">
                            was {c.from}
                          </span>
                        )}
                      </span>
                    </li>
                  )),
              )}
            </ul>
            {preview.total > preview.changes.length && (
              <p className="text-xs text-slate-500">
                Showing {preview.changes.length} of {preview.total} changes.
              </p>
            )}
            {preview.largeRemoval && (
              <label className="flex items-center gap-2 text-sm text-red-700">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                Yes, remove {preview.counts.removed} items from the site
              </label>
            )}
            <Button
              onClick={() => call(preview.token)}
              disabled={busy !== null || (preview.largeRemoval && !confirmed)}
              className="gap-2 bg-green-600 hover:bg-green-700"
            >
              {busy === "publish" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              Publish to the site
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
