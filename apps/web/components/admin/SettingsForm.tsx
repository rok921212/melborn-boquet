"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useApiData } from "./hooks";
import { ResourceForm, type FieldDef } from "./ResourceForm";
import { ErrorBox, Loading, Notice } from "./ui";

/** Edits a subset of ShopSettings via GET/PATCH /admin/settings. */
export function SettingsForm({ fields }: { fields: FieldDef[] }) {
  const { data, error, loading, setData } = useApiData<{ settings: Record<string, unknown> }>("/admin/settings");
  const [saved, setSaved] = useState(false);
  const [version, setVersion] = useState(0);

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} />;

  return (
    <div className="space-y-3">
      {saved ? <Notice>Settings saved.</Notice> : null}
      <ResourceForm
        key={version}
        fields={fields}
        item={data.settings}
        submitLabel="Save settings"
        onSubmit={async (payload) => {
          setSaved(false);
          const res = await api.patch<{ settings: Record<string, unknown> }>("/admin/settings", payload);
          setData(res);
          setVersion((v) => v + 1);
          setSaved(true);
        }}
      />
    </div>
  );
}

export const HHMM = (v: unknown) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? null : "Use 24-hour HH:mm, e.g. 13:00");
