"use client";

import React, { useId, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CheckCircle, Eye, Loader2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { NewSubject } from "@/components/NewSubject";
import { docFolder, FolderOption, suggestFolder } from "@/lib/library";

const label = (f: FolderOption) => f.path.join(" / ");

/** Files uploaded together: pick a folder once, approve or reject in one go. */
export function ReviewGroup({
  files,
  repeats,
  folders,
  onFolders,
  onDone,
}: {
  files: any[];
  repeats: Set<string>;
  folders: FolderOption[];
  onFolders: (created: FolderOption[]) => void;
  onDone: () => Promise<void> | void;
}) {
  const first = files[0];
  const id = useId();

  const byLabel = useMemo(
    () => new Map(folders.map((f) => [label(f), f])),
    [folders],
  );
  const suggestion = useMemo(() => suggestFolder(folders, first), [folders, first]);

  // null until edited, so the suggestion can arrive after the first render
  const [typedFolder, setTypedFolder] = useState<string | null>(null);
  const folderText = typedFolder ?? (suggestion ? label(suggestion) : "");
  const folder = byLabel.get(folderText);

  const [creating, setCreating] = useState(false);
  const choose = (all: FolderOption[], subject: FolderOption) => {
    setTypedFolder(label(docFolder(all, subject, first.docType)));
    setCreating(false);
  };

  const [names, setNames] = useState<Record<string, string>>({});
  const [skipped, setSkipped] = useState<Set<string>>(
    () => new Set(files.filter((f) => repeats.has(f._id)).map((f) => f._id)),
  );
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [sendEmail, setSendEmail] = useState(false);
  const [adminComment, setAdminComment] = useState("");
  const [busy, setBusy] = useState(false);

  const chosen = files.filter((f) => !skipped.has(f._id));
  const copies = files.filter((f) => repeats.has(f._id));
  const nameOf = (f: any) => names[f._id] ?? f.fileName;

  const toggle = (fileId: string) =>
    setSkipped((prev) => {
      const next = new Set(prev);
      if (!next.delete(fileId)) next.add(fileId);
      return next;
    });

  const submit = async (
    status: "approved" | "rejected",
    picked = chosen,
    why = reason,
  ) => {
    setBusy(true);
    try {
      const res = await fetch("/api/contributions/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: picked.map((f) => ({
            contributionId: f._id,
            requestId: f.requestId,
            documentId: f.documentId,
            fileName: nameOf(f),
          })),
          status,
          folderId: folder?.id,
          rejectionComment: status === "rejected" ? why : undefined,
          sendEmail,
          adminComment: sendEmail ? adminComment : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(
        status === "approved"
          ? `${picked.length} file(s) moved and published`
          : `${picked.length} file(s) rejected`,
      );
      if (data.emailFailed) toast.warning("Saved, but the email was not sent");
      setRejecting(false);
      setReason("");
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : "Something went wrong. Nothing was marked as done.",
      );
    } finally {
      await onDone();
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {first.subject} ({first.subjectCode})
          <Badge variant="outline">{first.docType}</Badge>
          {folders.length > 0 && !suggestion && <Badge>New subject</Badge>}
        </CardTitle>
        <p className="text-sm text-gray-600">
          {first.branch}, semester {first.semester}. From{" "}
          {first.contributorName || first.contributorEmail} on{" "}
          {new Date(
            first.uploadedAt || first.contributedAt,
          ).toLocaleDateString()}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="space-y-2">
          {files.map((f) => (
            <li key={f._id} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!skipped.has(f._id)}
                onChange={() => toggle(f._id)}
                disabled={busy}
                aria-label={`Include ${f.fileName}`}
              />
              <Input
                value={nameOf(f)}
                onChange={(e) =>
                  setNames((prev) => ({ ...prev, [f._id]: e.target.value }))
                }
                disabled={busy}
                aria-label={`File name for ${f.fileName}`}
              />
              {repeats.has(f._id) && (
                <Badge variant="outline" className="shrink-0 text-amber-700">
                  Sent before
                </Badge>
              )}
              <Button asChild size="sm" variant="outline" className="gap-1.5">
                <a href={f.webViewLink} target="_blank" rel="noreferrer">
                  <Eye className="h-3 w-3" />
                  View
                </a>
              </Button>
            </li>
          ))}
        </ul>

        <div>
          <label htmlFor={`${id}-folder`} className="text-sm font-medium">
            Destination folder
          </label>
          <Input
            id={`${id}-folder`}
            list="library-folders"
            value={folderText}
            onChange={(e) => setTypedFolder(e.target.value)}
            onFocus={(e) => e.target.select()}
            placeholder="Type a subject name or code"
            disabled={busy}
          />
          {!folder && (
            <p className="mt-1 text-xs text-amber-700">
              {folderText
                ? "Pick a folder from the list."
                : "No matching folder found. Pick one, or create the subject."}
            </p>
          )}
          {!creating && folders.length > 0 && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              disabled={busy}
              className="mt-1 text-sm text-blue-700 underline"
            >
              Create this subject
            </button>
          )}
        </div>
        {creating && (
          <NewSubject
            contribution={first}
            folders={folders}
            onUse={(subject) => choose(folders, subject)}
            onCreated={(subject, all) => {
              onFolders(all);
              choose(all, subject);
            }}
            onCancel={() => setCreating(false)}
          />
        )}

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={sendEmail}
            onChange={(e) => setSendEmail(e.target.checked)}
            disabled={busy}
          />
          Email the contributor
        </label>
        {sendEmail && (
          <Textarea
            placeholder="Add a comment (optional)"
            aria-label="Comment for the contributor"
            value={adminComment}
            onChange={(e) => setAdminComment(e.target.value)}
          />
        )}
        {rejecting && (
          <Textarea
            placeholder="Why are these files being rejected?"
            aria-label="Rejection reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}

        <div className="flex flex-wrap gap-2">
          {rejecting ? (
            <>
              <Button
                size="sm"
                onClick={() => submit("rejected")}
                disabled={busy || !reason.trim() || !chosen.length}
                className="gap-1.5 bg-red-600 hover:bg-red-700"
              >
                {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                Reject {chosen.length} file(s)
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setRejecting(false)}
                disabled={busy}
              >
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                onClick={() => submit("approved")}
                disabled={
                  busy ||
                  !folder ||
                  !chosen.length ||
                  chosen.some((f) => !nameOf(f).trim())
                }
                className="gap-1.5 bg-green-600 hover:bg-green-700"
              >
                {busy ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <CheckCircle className="h-3 w-3" />
                )}
                Approve {chosen.length} file(s)
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setRejecting(true)}
                disabled={busy || !chosen.length}
                className="gap-1.5 text-red-600 hover:text-red-700"
              >
                <XCircle className="h-3 w-3" />
                Reject
              </Button>
              {copies.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    submit("rejected", copies, "You already uploaded this file")
                  }
                  disabled={busy}
                >
                  Reject {copies.length} repeated file(s)
                </Button>
              )}
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function ReviewQueue({
  title,
  contributions,
  repeats,
  folders,
  onFolders,
  onDone,
}: {
  title: string;
  contributions: any[];
  repeats: Set<string>;
  folders: FolderOption[];
  onFolders: (created: FolderOption[]) => void;
  onDone: () => Promise<void> | void;
}) {
  if (!contributions.length) return null;

  const groups = new Map<string, any[]>();
  for (const c of contributions) {
    // Request uploads carry no session id, so each stands alone.
    const key = c.uploadSessionId || c._id;
    groups.set(key, [...(groups.get(key) || []), c]);
  }

  return (
    <div className="mb-8">
      <h2 className="mb-4 text-xl font-semibold text-yellow-700">{title}</h2>
      <datalist id="library-folders">
        {folders.map((f) => (
          <option key={f.id} value={label(f)} />
        ))}
      </datalist>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        {[...groups].map(([key, files]) => (
          <ReviewGroup
            key={key}
            files={files}
            repeats={repeats}
            folders={folders}
            onFolders={onFolders}
            onDone={onDone}
          />
        ))}
      </div>
    </div>
  );
}
