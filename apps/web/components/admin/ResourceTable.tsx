"use client";

import { useState, type ReactNode } from "react";
import { api, errorMessage } from "@/lib/api";
import { useApiData } from "./hooks";
import { ResourceForm, type FieldDef, type FormValues } from "./ResourceForm";
import { Btn, Card, ErrorBox, Loading } from "./ui";

export interface Column<T> {
  label: string;
  render: (item: T) => ReactNode;
  className?: string;
}

/** Plain responsive table. */
export function ResourceTable<T extends { id: string | number }>({
  columns,
  rows,
  actions,
  empty = "Nothing here yet.",
  caption,
}: {
  columns: Column<T>[];
  rows: T[];
  actions?: (item: T) => ReactNode;
  empty?: string;
  caption?: string;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
      <table className="min-w-full divide-y divide-stone-200 text-sm">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead className="bg-stone-50 text-left text-xs font-semibold uppercase tracking-wide text-stone-500">
          <tr>
            {columns.map((c) => (
              <th key={c.label} scope="col" className={`px-3 py-2 ${c.className ?? ""}`}>
                {c.label}
              </th>
            ))}
            {actions ? (
              <th scope="col" className="px-3 py-2 text-right">
                <span className="sr-only">Actions</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length + (actions ? 1 : 0)} className="px-3 py-6 text-center text-stone-500">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.id} className="hover:bg-stone-50">
                {columns.map((c) => (
                  <td key={c.label} className={`px-3 py-2 align-top ${c.className ?? ""}`}>
                    {c.render(r)}
                  </td>
                ))}
                {actions ? <td className="whitespace-nowrap px-3 py-2 text-right align-top">{actions(r)}</td> : null}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export const ActiveBadge = ({ active }: { active: boolean }) => (
  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${active ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-500"}`}>
    {active ? "Active" : "Inactive"}
  </span>
);

/**
 * List + create/edit/delete for one `/admin/<res>` resource following the CRUD contract:
 * GET → { items }, POST → { item }, PATCH /:id → { item }, DELETE /:id → 204.
 */
export function ResourceCrud<T extends { id: string | number }>({
  path,
  title,
  singular,
  fields,
  columns,
  defaults,
  deleteLabel = "Delete",
  canDelete = true,
  toPayload,
  validate,
  filter,
  extraActions,
  intro,
}: {
  path: string;
  title: string;
  singular: string;
  fields: FieldDef[];
  columns: Column<T>[];
  defaults?: FormValues;
  /** "Deactivate" for soft-deleted models. */
  deleteLabel?: string;
  canDelete?: boolean | ((item: T) => boolean);
  toPayload?: (payload: Record<string, unknown>, item: T | null) => Record<string, unknown>;
  validate?: (payload: Record<string, unknown>) => string | null;
  filter?: (item: T) => boolean;
  extraActions?: (item: T, reload: () => void) => ReactNode;
  intro?: ReactNode;
}) {
  const { data, error, loading, reload } = useApiData<{ items: T[] }>(path);
  const [editing, setEditing] = useState<T | "new" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function save(payload: Record<string, unknown>) {
    const item = editing === "new" ? null : editing;
    const body = toPayload ? toPayload(payload, item) : payload;
    if (item) await api.patch(`${path}/${item.id}`, body);
    else await api.post(path, body);
    setEditing(null);
    reload();
  }

  async function remove(item: T) {
    if (!window.confirm(`${deleteLabel} this ${singular.toLowerCase()}?`)) return;
    setActionError(null);
    try {
      await api.delete(`${path}/${item.id}`);
      reload();
    } catch (e) {
      setActionError(errorMessage(e));
    }
  }

  const rows = (data?.items ?? []).filter((i) => (filter ? filter(i) : true));

  return (
    <Card
      title={title}
      actions={
        editing === null ? (
          <Btn variant="primary" onClick={() => setEditing("new")}>
            Add {singular.toLowerCase()}
          </Btn>
        ) : null
      }
    >
      {intro ? <div className="mb-3 text-sm text-stone-600">{intro}</div> : null}
      {editing !== null ? (
        <div className="mb-4 rounded-md border border-rose-100 bg-rose-50/40 p-4">
          <h3 className="mb-3 text-sm font-semibold">{editing === "new" ? `New ${singular.toLowerCase()}` : `Edit ${singular.toLowerCase()}`}</h3>
          <ResourceForm
            key={editing === "new" ? "new" : String(editing.id)}
            fields={fields}
            item={editing === "new" ? null : (editing as unknown as Record<string, unknown>)}
            defaults={defaults}
            validate={validate}
            onSubmit={save}
            onCancel={() => setEditing(null)}
            submitLabel={editing === "new" ? `Create ${singular.toLowerCase()}` : "Save changes"}
          />
        </div>
      ) : null}
      <ErrorBox error={error ?? actionError} />
      {loading && !data ? (
        <Loading />
      ) : (
        <ResourceTable
          caption={title}
          columns={columns}
          rows={rows}
          actions={(item) => (
            <div className="flex justify-end gap-1">
              {extraActions?.(item, reload)}
              <Btn variant="ghost" onClick={() => setEditing(item)} aria-label={`Edit ${singular.toLowerCase()} ${item.id}`}>
                Edit
              </Btn>
              {(typeof canDelete === "function" ? canDelete(item) : canDelete) ? (
                <Btn variant="ghost" className="text-red-700" onClick={() => remove(item)}>
                  {deleteLabel}
                </Btn>
              ) : null}
            </div>
          )}
        />
      )}
    </Card>
  );
}
