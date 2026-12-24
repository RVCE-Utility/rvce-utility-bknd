"use client";

import React, { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { FolderOption, semestersFor, similarSubjects } from "@/lib/library";

/** Creates a missing subject in Drive. Approving the upload publishes it. */
export function NewSubject({
  contribution,
  folders,
  onUse,
  onCreated,
  onCancel,
}: {
  contribution: any;
  folders: FolderOption[];
  onUse: (subject: FolderOption) => void;
  onCreated: (subject: FolderOption, all: FolderOption[]) => void;
  onCancel: () => void;
}) {
  const id = useId();
  // semesters, and elective groups inside them
  const places = folders.filter((f) => f.path.length === 2 || f.choose);
  const [parentId, setParentId] = useState(() => {
    const { own } = semestersFor(places, contribution);
    return own.length === 1 ? own[0].id : "";
  });
  const [name, setName] = useState<string>(contribution.subject);
  const [code, setCode] = useState<string>(
    // "NA" is what the upload form sends for a subject without a code
    contribution.subjectCode === "NA" ? "" : contribution.subjectCode,
  );
  const [busy, setBusy] = useState(false);

  const parent = places.find((p) => p.id === parentId);
  const similar = parent ? similarSubjects(folders, parent, name, code) : [];

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parent) return;
    setBusy(true);
    try {
      const res = await fetch("/api/content-manager/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parentId,
          name: code.trim()
            ? `${name.trim()} (${code.trim().toUpperCase()})`
            : name.trim(),
        }),
      });
      const data = await res.json();
      // 409: created earlier but not published, or added directly in Drive
      const made = res.status === 409 ? data.existing : data;
      if (!made?.id) throw new Error(data.error);

      const path = [...parent.path, made.name];
      const subject = { id: made.id, path };
      if (res.status === 409)
        toast.info(
          `"${made.name}" is already in Drive, so it was selected. Approving publishes the folder and anything in it.`,
        );
      else if (data.warning) toast.warning(data.warning);
      else toast.success(`Created "${made.name}". Approve to publish it.`);
      onCreated(subject, [
        subject,
        ...made.children.map((c: { id: string; name: string }) => ({
          id: c.id,
          path: [...path, c.name],
        })),
      ]);
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : "Could not create the subject",
      );
      setBusy(false);
    }
  };

  return (
    <form onSubmit={create} className="space-y-3 rounded-md border p-3">
      <div>
        <label htmlFor={`${id}-place`} className="text-sm font-medium">
          Semester or elective group
        </label>
        <select
          id={`${id}-place`}
          value={parentId}
          onChange={(e) => setParentId(e.target.value)}
          disabled={busy}
          className="h-10 w-full rounded-md border bg-white px-3 text-sm"
        >
          <option value="">Choose where it belongs</option>
          {places.map((p) => (
            <option key={p.id} value={p.id}>
              {p.path.join(" / ")}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Subject name"
          aria-label="Subject name"
          disabled={busy}
          className="min-w-40 flex-1"
        />
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Code"
          aria-label="Subject code"
          disabled={busy}
          className="w-32"
        />
      </div>
      {similar.length > 0 && (
        <div className="text-sm">
          <p className="text-amber-700">Similar subjects already there:</p>
          <ul>
            {similar.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => onUse(s)}
                  disabled={busy}
                  className="text-left text-blue-700 underline"
                >
                  Use {s.path.slice(2).join(" / ")}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={busy || !parent || !name.trim()}
          className="gap-1.5"
        >
          {busy ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Plus className="h-3 w-3" />
          )}
          Create in Drive
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onCancel}
          disabled={busy}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
