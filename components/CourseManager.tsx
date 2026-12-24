"use client";

import React, { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { FolderOption } from "@/lib/library";

interface Subfolder {
  id: string;
  name: string;
  choose: boolean;
}

const API = "/api/content-manager/folders";

async function request(url: string, method = "GET", body?: object) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Something went wrong");
  return data;
}

const showError = (error: unknown) =>
  toast.error(error instanceof Error ? error.message : "Something went wrong");

/** Adds semesters and subjects in Drive. DriveSync below puts them live. */
export function CourseManager() {
  const [places, setPlaces] = useState<FolderOption[]>([]);
  const [parentId, setParentId] = useState("");
  const [children, setChildren] = useState<Subfolder[] | null>(null);
  const [group, setGroup] = useState<Subfolder | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    request("/api/contributions/folders")
      .then((data) =>
        setPlaces(
          data.folders.filter((f: FolderOption) => f.path.length <= 2),
        ),
      )
      .catch(showError);
  }, []);

  const parent = places.find((p) => p.id === parentId);
  const isYear = parent?.path.length === 1;

  const open = async (id: string) => {
    setParentId(id);
    setChildren(null);
    setGroup(null);
    if (!id) return;
    setBusy(true);
    try {
      setChildren((await request(`${API}?parentId=${id}`)).folders);
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const fullName = code.trim()
        ? `${name.trim()} (${code.trim().toUpperCase()})`
        : name.trim();
      const data = await request(API, "POST", {
        parentId: group?.id ?? parentId,
        name: fullName,
      });
      if (data.warning) toast.warning(data.warning);
      else toast.success(`Added ${fullName} in Drive. Publish it below.`);
      setName("");
      setCode("");
      if (!group)
        setChildren((prev) => [
          ...(prev || []),
          { id: data.id, name: fullName, choose: false },
        ]);
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (folder: Subfolder) => {
    setBusy(true);
    try {
      const choose = !folder.choose;
      await request(API, "PATCH", { parentId, folderId: folder.id, choose });
      setChildren(
        (prev) =>
          prev?.map((c) => (c.id === folder.id ? { ...c, choose } : c)) ?? null,
      );
      if (!choose && group?.id === folder.id) setGroup(null);
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-blue-200 bg-white shadow-sm">
      <CardHeader>
        <CardTitle>Semesters and subjects</CardTitle>
        <p className="text-sm text-slate-600">
          Changes here are made in Google Drive. Publish them with Sync from
          Drive below.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-2">
          <select
            aria-label="Year or semester"
            className="h-9 rounded-md border px-2 text-sm"
            value={parentId}
            disabled={busy}
            onChange={(e) => open(e.target.value)}
          >
            <option value="">Choose a year or semester</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.path.join(" / ")}
              </option>
            ))}
          </select>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        </div>

        {children && (
          <>
            <ul className="divide-y rounded-md border text-sm">
              {children.length === 0 && (
                <li className="p-2 text-slate-500">Nothing here yet.</li>
              )}
              {children.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-2"
                >
                  <span>{c.name}</span>
                  {!isYear && (
                    <span className="flex items-center gap-3">
                      {c.choose && (
                        <button
                          type="button"
                          className="text-blue-700 underline"
                          onClick={() => setGroup(c)}
                        >
                          Add an option
                        </button>
                      )}
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={c.choose}
                          disabled={busy}
                          onChange={() => toggle(c)}
                        />
                        Students choose one
                      </label>
                    </span>
                  )}
                </li>
              ))}
            </ul>

            <form onSubmit={add} className="flex flex-wrap items-center gap-2">
              <Input
                className="min-w-48 flex-1"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label={isYear ? "Semester name" : "Subject name"}
                placeholder={
                  isYear ? "Semester, e.g. 5-Sem-ECE" : "Subject name"
                }
                disabled={busy}
              />
              {!isYear && (
                <Input
                  className="w-36"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  aria-label="Subject code"
                  placeholder="Code"
                  disabled={busy}
                />
              )}
              <Button
                type="submit"
                disabled={busy || !name.trim()}
                className="gap-1.5"
              >
                <Plus className="h-4 w-4" />
                {isYear ? "Add semester" : `Add to ${group?.name ?? parent?.path[1]}`}
              </Button>
              {group && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setGroup(null)}
                >
                  Cancel
                </Button>
              )}
            </form>
          </>
        )}
      </CardContent>
    </Card>
  );
}
