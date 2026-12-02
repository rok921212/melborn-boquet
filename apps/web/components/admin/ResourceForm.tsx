"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { errorMessage } from "@/lib/api";
import { centsToDollars, dollarsToCents, splitList } from "./hooks";
import { Btn, ErrorBox, inputCls, labelCls } from "./ui";
import { uploadFile, type UploadFolder } from "./upload";

/**
 * Field-config driven form. Form state holds "editing" values (money as dollar strings, lists as
 * comma text); `fromForm` converts back to the API payload (money → integer cents, etc).
 */

export type FieldType =
  | "text"
  | "textarea"
  | "number"
  | "money"
  | "checkbox"
  | "select"
  | "color"
  | "date"
  | "datetime"
  | "list"
  | "image"
  | "images"
  | "weekdays"
  | "json"
  | "custom";

export type FormValues = Record<string, unknown>;

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  /** For number/money: blank input becomes null (otherwise blank is an error when required, or 0). */
  nullable?: boolean;
  options?: { value: string; label: string }[];
  placeholder?: string;
  help?: string;
  /** Upload folder for image/images fields. */
  folder?: UploadFolder;
  /** Accept attribute for uploads. */
  accept?: string;
  wide?: boolean;
  /** Validate the parsed value (after fromForm); return an error message. */
  validate?: (value: unknown, values: FormValues) => string | null;
  /** For type "custom". */
  render?: (props: { value: unknown; onChange: (v: unknown) => void; values: FormValues; id: string }) => ReactNode;
  toForm?: (value: unknown) => unknown;
  fromForm?: (value: unknown) => unknown;
  /** Hide the field when this returns false. */
  showIf?: (values: FormValues) => boolean;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function toFormValue(f: FieldDef, v: unknown): unknown {
  if (f.toForm) return f.toForm(v);
  switch (f.type) {
    case "money":
      return typeof v === "number" ? centsToDollars(v) : "";
    case "number":
      return typeof v === "number" ? String(v) : "";
    case "checkbox":
      return Boolean(v);
    case "list":
      return Array.isArray(v) ? v.join(", ") : "";
    case "images":
      return Array.isArray(v) ? v : [];
    case "weekdays":
      return Array.isArray(v) ? v : [];
    case "json":
      return v === undefined || v === null ? "" : JSON.stringify(v, null, 2);
    case "date":
    case "datetime":
      return typeof v === "string" ? v.slice(0, 10) : "";
    default:
      return v ?? "";
  }
}

export function fromFormValue(f: FieldDef, v: unknown): { value?: unknown; error?: string } {
  if (f.fromForm) return { value: f.fromForm(v) };
  const s = typeof v === "string" ? v.trim() : v;
  switch (f.type) {
    case "money": {
      if (s === "") return f.nullable ? { value: null } : f.required ? { error: `${f.label} is required` } : { value: 0 };
      const c = dollarsToCents(s as string);
      if (c === null || c < 0) return { error: `${f.label} must be a dollar amount` };
      return { value: c };
    }
    case "number": {
      if (s === "") return f.nullable ? { value: null } : f.required ? { error: `${f.label} is required` } : { value: 0 };
      const n = Number(s);
      if (!Number.isInteger(n)) return { error: `${f.label} must be a whole number` };
      return { value: n };
    }
    case "checkbox":
      return { value: Boolean(v) };
    case "list":
      return { value: splitList(String(v ?? "")) };
    case "json": {
      if (s === "") return f.required ? { error: `${f.label} is required` } : { value: null };
      try {
        return { value: JSON.parse(s as string) };
      } catch (e) {
        return { error: `${f.label}: invalid JSON (${(e as Error).message})` };
      }
    }
    case "datetime":
      // Expires at the end of the chosen day, Melbourne time (AEST/AEDT both fine for a cut-off).
      return { value: s ? new Date(`${s}T23:59:59+10:00`).toISOString() : null };
    case "date":
    case "image":
      if (s === "" && f.required) return { error: `${f.label} is required` };
      return { value: s === "" ? null : s };
    case "text":
    case "textarea":
    case "select":
    case "color":
      if (s === "" && f.required) return { error: `${f.label} is required` };
      return { value: s === "" && f.nullable ? null : s };
    default:
      return { value: v };
  }
}

export function initialValues(fields: FieldDef[], item: Record<string, unknown> | null, defaults: FormValues = {}): FormValues {
  const out: FormValues = {};
  for (const f of fields) {
    const raw = item ? item[f.name] : defaults[f.name];
    out[f.name] = toFormValue(f, raw);
  }
  return out;
}

export function collectPayload(fields: FieldDef[], values: FormValues): { payload: Record<string, unknown>; errors: string[] } {
  const payload: Record<string, unknown> = {};
  const errors: string[] = [];
  for (const f of fields) {
    if (f.showIf && !f.showIf(values)) continue;
    const r = fromFormValue(f, values[f.name]);
    if (r.error) errors.push(r.error);
    else {
      const err = f.validate?.(r.value, values);
      if (err) errors.push(err);
      payload[f.name] = r.value;
    }
  }
  return { payload, errors };
}

function UploadInput({ folder, accept, onUploaded, multiple }: { folder: UploadFolder; accept?: string; onUploaded: (urls: string[]) => void; multiple?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="mt-1">
      <label className="inline-flex cursor-pointer items-center rounded-md border border-dashed border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50">
        {busy ? "Uploading…" : multiple ? "Upload images" : "Upload file"}
        <input
          type="file"
          className="sr-only"
          accept={accept ?? "image/png,image/jpeg,image/webp"}
          multiple={multiple}
          disabled={busy}
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (!files.length) return;
            setBusy(true);
            setErr(null);
            try {
              const urls: string[] = [];
              for (const file of files) urls.push(await uploadFile(file, folder));
              onUploaded(urls);
            } catch (ex) {
              setErr(errorMessage(ex));
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {err ? <p className="mt-1 text-xs text-red-700">{err}</p> : null}
    </div>
  );
}

export function FieldInput({ field: f, value, onChange, values, id }: { field: FieldDef; value: unknown; onChange: (v: unknown) => void; values: FormValues; id: string }) {
  switch (f.type) {
    case "textarea":
    case "json":
      return (
        <textarea
          id={id}
          className={`${inputCls} ${f.type === "json" ? "font-mono text-xs" : ""}`}
          rows={f.type === "json" ? 12 : 3}
          value={String(value ?? "")}
          placeholder={f.placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "checkbox":
      return <input id={id} type="checkbox" className="h-4 w-4 accent-rose-700" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />;
    case "select":
      return (
        <select id={id} className={inputCls} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
          {!f.required ? <option value="">—</option> : null}
          {f.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case "color":
      return (
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label={`${f.label} picker`}
            className="h-8 w-10 cursor-pointer rounded border border-stone-300"
            value={/^#[0-9a-f]{6}$/i.test(String(value)) ? String(value) : "#000000"}
            onChange={(e) => onChange(e.target.value)}
          />
          <input id={id} className={`${inputCls} font-mono`} value={String(value ?? "")} placeholder="#e11d48" onChange={(e) => onChange(e.target.value)} />
        </div>
      );
    case "money":
      return (
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-stone-500">$</span>
          <input id={id} inputMode="decimal" className={`${inputCls} pl-6`} value={String(value ?? "")} placeholder={f.placeholder ?? "0.00"} onChange={(e) => onChange(e.target.value)} />
        </div>
      );
    case "number":
      return <input id={id} type="number" step={1} className={inputCls} value={String(value ?? "")} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />;
    case "date":
    case "datetime":
      return <input id={id} type="date" className={inputCls} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
    case "weekdays": {
      const days = (value as number[]) ?? [];
      return (
        <div id={id} className="flex flex-wrap gap-2">
          {WEEKDAYS.map((d, i) => {
            const n = i + 1;
            return (
              <label key={d} className="inline-flex items-center gap-1 text-sm">
                <input
                  type="checkbox"
                  className="accent-rose-700"
                  checked={days.includes(n)}
                  onChange={(e) => onChange(e.target.checked ? [...days, n].sort() : days.filter((x) => x !== n))}
                />
                {d}
              </label>
            );
          })}
        </div>
      );
    }
    case "image": {
      const url = String(value ?? "");
      return (
        <div>
          <input id={id} className={inputCls} value={url} placeholder="https://…" onChange={(e) => onChange(e.target.value)} />
          {f.folder ? <UploadInput folder={f.folder} accept={f.accept} onUploaded={([u]) => onChange(u)} /> : null}
        </div>
      );
    }
    case "images": {
      const urls = (value as string[]) ?? [];
      return (
        <div id={id}>
          <ul className="flex flex-wrap gap-2">
            {urls.map((u, i) => (
              <li key={`${u}-${i}`} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of arbitrary upload URLs */}
                <img src={u} alt="" className="h-16 w-16 rounded border border-stone-200 object-cover" />
                <button
                  type="button"
                  aria-label={`Remove image ${i + 1}`}
                  className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full bg-stone-800 text-xs text-white"
                  onClick={() => onChange(urls.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          {f.folder ? <UploadInput folder={f.folder} multiple onUploaded={(us) => onChange([...urls, ...us])} /> : null}
        </div>
      );
    }
    case "custom":
      return <>{f.render?.({ value, onChange, values, id })}</>;
    default:
      return <input id={id} className={inputCls} value={String(value ?? "")} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />;
  }
}

export function ResourceForm({
  fields,
  item,
  defaults,
  onSubmit,
  onCancel,
  submitLabel = "Save",
  validate,
}: {
  fields: FieldDef[];
  item: Record<string, unknown> | null;
  defaults?: FormValues;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
  onCancel?: () => void;
  submitLabel?: string;
  validate?: (payload: Record<string, unknown>) => string | null;
}) {
  const baseId = useId();
  const [values, setValues] = useState<FormValues>(() => initialValues(fields, item, defaults));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const { payload, errors } = collectPayload(fields, values);
    const extra = errors.length ? null : validate?.(payload);
    if (errors.length || extra) {
      setError([...errors, extra].filter(Boolean).join(". "));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(payload);
    } catch (ex) {
      setError(errorMessage(ex));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => {
          if (f.showIf && !f.showIf(values)) return null;
          const id = `${baseId}-${f.name}`;
          const input = <FieldInput field={f} id={id} value={values[f.name]} values={values} onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))} />;
          if (f.type === "checkbox")
            return (
              <div key={f.name} className={`flex items-center gap-2 ${f.wide ? "sm:col-span-2" : ""}`}>
                {input}
                <label htmlFor={id} className="text-sm text-stone-800">
                  {f.label}
                </label>
                {f.help ? <span className="text-xs text-stone-500">— {f.help}</span> : null}
              </div>
            );
          const wide = f.wide || ["textarea", "json", "images", "custom", "weekdays"].includes(f.type);
          return (
            <div key={f.name} className={wide ? "sm:col-span-2" : ""}>
              <label htmlFor={id} className={labelCls}>
                {f.label}
                {f.required ? <span className="text-rose-700"> *</span> : null}
              </label>
              <div className="mt-1">{input}</div>
              {f.help ? <p className="mt-1 text-xs text-stone-500">{f.help}</p> : null}
            </div>
          );
        })}
      </div>
      <ErrorBox error={error} />
      <div className="flex gap-2">
        <Btn type="submit" variant="primary" disabled={busy}>
          {busy ? "Saving…" : submitLabel}
        </Btn>
        {onCancel ? (
          <Btn onClick={onCancel} disabled={busy}>
            Cancel
          </Btn>
        ) : null}
      </div>
    </form>
  );
}
