"use client";

import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useApiData } from "@/components/admin/hooks";
import { Btn, Card, ErrorBox, inputCls, Loading, Notice, PageHeader } from "@/components/admin/ui";

interface StockDto {
  flowers: { id: string; name: string; stock: number; lowStockAt: number; active: boolean }[];
  productSizes: { id: string; productName: string; name: string; stock: number | null; active: boolean }[];
  addons: { id: string; name: string; stock: number | null; active: boolean }[];
}

/** Edited values keyed by `${kind}:${id}:${field}`; raw strings until Save. */
type Edits = Record<string, string>;

const numCls = `${inputCls} w-24 text-right tabular-nums`;

export default function AdminStockPage() {
  const { data, error, loading, reload } = useApiData<StockDto>("/admin/stock");
  const [edits, setEdits] = useState<Edits>({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);

  const val = (key: string, original: number | null) => (key in edits ? edits[key] : original === null ? "" : String(original));
  const set = (key: string, v: string) => {
    setNotice(null);
    setEdits((e) => ({ ...e, [key]: v }));
  };
  const dirty = Object.keys(edits).length;

  async function save() {
    if (!data) return;
    const errors: string[] = [];
    const parse = (raw: string, label: string, nullable: boolean): number | null | undefined => {
      const s = raw.trim();
      if (s === "") {
        if (nullable) return null;
        errors.push(`${label}: required`);
        return undefined;
      }
      const n = Number(s);
      if (!Number.isInteger(n) || n < 0) {
        errors.push(`${label}: must be a whole number ≥ 0`);
        return undefined;
      }
      return n;
    };

    const flowers = data.flowers
      .filter((f) => `f:${f.id}:stock` in edits || `f:${f.id}:low` in edits)
      .map((f) => ({
        id: f.id,
        stock: parse(val(`f:${f.id}:stock`, f.stock), f.name, false) as number,
        lowStockAt: parse(val(`f:${f.id}:low`, f.lowStockAt), `${f.name} threshold`, false) as number,
      }));
    const productSizes = data.productSizes
      .filter((s) => `p:${s.id}:stock` in edits)
      .map((s) => ({ id: s.id, stock: parse(val(`p:${s.id}:stock`, s.stock), `${s.productName} ${s.name}`, true) as number | null }));
    const addons = data.addons
      .filter((a) => `a:${a.id}:stock` in edits)
      .map((a) => ({ id: a.id, stock: parse(val(`a:${a.id}:stock`, a.stock), a.name, true) as number | null }));

    if (errors.length) {
      setSaveError(errors.join(". "));
      return;
    }
    setBusy(true);
    setSaveError(null);
    try {
      await api.patch("/admin/stock", { flowers, productSizes, addons });
      setEdits({});
      setNotice(`Saved ${flowers.length + productSizes.length + addons.length} row(s).`);
      reload();
    } catch (e) {
      setSaveError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const visible = <T extends { active: boolean }>(rows: T[]) => rows.filter((r) => showInactive || r.active);

  return (
    <>
      <PageHeader title="Stock">
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-rose-700" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Show inactive
        </label>
        <Btn onClick={() => setEdits({})} disabled={!dirty || busy}>
          Discard
        </Btn>
        <Btn variant="primary" onClick={save} disabled={!dirty || busy}>
          {busy ? "Saving…" : `Save${dirty ? ` (${dirty})` : ""}`}
        </Btn>
      </PageHeader>
      <div className="mb-4 space-y-2">
        <ErrorBox error={error ?? saveError} />
        {notice ? <Notice>{notice}</Notice> : null}
      </div>
      {loading && !data ? <Loading /> : null}
      {data ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card title="Flower stems" className="xl:row-span-2">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-stone-500">
                <tr>
                  <th className="py-1">Flower</th>
                  <th className="text-right">Stock</th>
                  <th className="text-right">Alert at</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {visible(data.flowers).map((f) => {
                  const stock = Number(val(`f:${f.id}:stock`, f.stock));
                  const low = Number(val(`f:${f.id}:low`, f.lowStockAt));
                  return (
                    <tr key={f.id} className={stock <= low ? "bg-amber-50" : ""}>
                      <td className="py-1.5 pr-2">
                        {f.name}
                        {!f.active ? <span className="ml-1 text-xs text-stone-400">(inactive)</span> : null}
                      </td>
                      <td className="py-1 text-right">
                        <input aria-label={`${f.name} stock`} type="number" min={0} className={numCls} value={val(`f:${f.id}:stock`, f.stock)} onChange={(e) => set(`f:${f.id}:stock`, e.target.value)} />
                      </td>
                      <td className="py-1 pl-2 text-right">
                        <input aria-label={`${f.name} low-stock threshold`} type="number" min={0} className={numCls} value={val(`f:${f.id}:low`, f.lowStockAt)} onChange={(e) => set(`f:${f.id}:low`, e.target.value)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
          <Card title="Product sizes">
            <p className="mb-2 text-xs text-stone-500">Blank = made to order (unlimited).</p>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-stone-100">
                {visible(data.productSizes).map((s) => (
                  <tr key={s.id}>
                    <td className="py-1.5 pr-2">
                      {s.productName} <span className="text-stone-500">— {s.name}</span>
                    </td>
                    <td className="py-1 text-right">
                      <input aria-label={`${s.productName} ${s.name} stock`} type="number" min={0} placeholder="∞" className={numCls} value={val(`p:${s.id}:stock`, s.stock)} onChange={(e) => set(`p:${s.id}:stock`, e.target.value)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title="Add-ons">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-stone-100">
                {visible(data.addons).map((a) => (
                  <tr key={a.id}>
                    <td className="py-1.5 pr-2">{a.name}</td>
                    <td className="py-1 text-right">
                      <input aria-label={`${a.name} stock`} type="number" min={0} placeholder="∞" className={numCls} value={val(`a:${a.id}:stock`, a.stock)} onChange={(e) => set(`a:${a.id}:stock`, e.target.value)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      ) : null}
    </>
  );
}
