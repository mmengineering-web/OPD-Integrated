/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";
import { L } from "@/lib/core/lang.js";
import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { core } from "@/lib/boot";
import { Button } from "./ui/button";

const FIELDS: [string, string][] = [
  ["work_date", L("Date", "Tanggal")], ["shift", "Shift"], ["rig_id", "Rig"], ["hole_id", "Hole ID"], ["from_m", L("From (m)", "Dari (m)")], ["to_m", L("To (m)", "Sampai (m)")],
  ["layer", "Layer"], ["core_len_m", "Core (m)"], ["downtime_hours", L("Downtime (h)", "Downtime (jam)")], ["downtime_reason", L("Downtime reason", "Alasan downtime")], ["remarks", L("Remarks", "Catatan")], ["updated_at", L("Last changed", "Terakhir diubah")],
];
const show = (k: string, v: any) => v == null || v === "" ? "–" : k === "updated_at" ? new Date(v).toLocaleString("id-ID") : String(v);

// Drilling Progress only: this phone's refused entry next to the server entry (or entries) it overlaps.
// Nothing is overwritten automatically. The version that loses is kept on the server as a deleted row.
export function ConflictCompare({ id, onClose }: { id: string | null; onClose: () => void }) {
  const [d, setD] = useState<{ mine: any; theirs: any[] } | null>(null);
  const [ask, setAsk] = useState<"mine" | "server" | null>(null);

  useEffect(() => {
    setD(null); setAsk(null);
    if (!id) return;
    core().then(async ({ D }) => {
      const mine = await D.db.progress.get(id);
      if (!mine) return;
      const same = await D.db.progress.where("hole_id").equals(mine.hole_id).toArray();
      const unsent = new Set((await D.db.outbox.toArray()).map((o: any) => o.rec_id));
      const theirs = same.filter((p: any) => p.id !== id && !p.is_deleted && !unsent.has(p.id) && mine.from_m < p.to_m && mine.to_m > p.from_m);
      setD({ mine, theirs });
    });
  }, [id]);

  // server rows that reach outside my interval: replacing them would leave a gap
  const wider = d?.theirs.filter(t => t.from_m < d.mine.from_m || t.to_m > d.mine.to_m) ?? [];

  async function apply() {
    if (!d || !ask) return;
    const { D, S } = await core();
    if (ask === "mine") {
      for (const t of d.theirs) await D.saveRecord("progress", { ...t, is_deleted: true });
      await D.saveRecord("progress", { ...d.mine });   // queued again, after the removals
    } else await D.saveRecord("progress", { ...d.mine, is_deleted: true });
    S.syncSoon();
    onClose();
  }

  return (
    <Dialog.Root open={!!id} onOpenChange={o => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[81] max-h-[85vh] w-[min(94vw,34rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border bg-popover p-4 shadow-xl outline-none">
          <Dialog.Title className="text-base font-semibold">{L("Compare duplicate data", "Bandingkan data ganda")}</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">{L("Highlighted rows differ between this phone and the server.", "Baris berwarna berbeda antara HP ini dan server.")}</Dialog.Description>
          {!d ? <p className="mt-3 text-sm">{L("Loading…", "Memuat…")}</p> : !d.theirs.length ? (
            <p className="mt-3 text-sm">{L("The server entry is not on this phone yet. Go online, wait for sync, then open this again.", "Data server belum ada di HP ini. Sambungkan internet, tunggu sinkron, lalu buka lagi.")}</p>
          ) : (
            <>
              {d.theirs.map(t => (
                <table key={t.id} className="mt-3 w-full text-sm">
                  <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-medium">{L("Field", "Kolom")}</th><th className="font-medium">Server</th><th className="font-medium">{L("This phone", "HP ini")}</th></tr></thead>
                  <tbody>
                    {FIELDS.map(([k, label]) => (
                      <tr key={k} className={k !== "updated_at" && show(k, t[k]) !== show(k, d.mine[k]) ? "bg-[var(--warning-bg)]" : ""}>
                        <td className="border-t py-1 pr-2 text-muted-foreground">{label}</td><td className="border-t pr-2">{show(k, t[k])}</td><td className="border-t">{show(k, d.mine[k])}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ))}
              {!!wider.length && <p className="mt-2 text-sm text-danger">{L("The server entry covers depth outside yours. Replacing it removes that depth and it must be entered again.", "Data server mencakup kedalaman di luar data Anda. Jika diganti, kedalaman itu hilang dan harus diinput lagi.")}</p>}
              {ask && <p className="mt-3 text-sm font-medium">{ask === "mine" ? L(`Remove ${d.theirs.length} server entry and send this phone's entry?`, `Hapus ${d.theirs.length} data server dan kirim data HP ini?`) : L("Discard this phone's entry and keep the server entry?", "Buang data HP ini dan pakai data server?")}</p>}
            </>
          )}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={ask ? () => setAsk(null) : onClose}>{ask ? L("Cancel", "Batal") : L("Close", "Tutup")}</Button>
            {!!d?.theirs.length && (ask
              ? <Button variant="destructive" onClick={apply}>{L("Yes, continue", "Ya, lanjut")}</Button>
              : <><Button variant="outline" onClick={() => setAsk("server")}>{L("Keep server data", "Pakai data server")}</Button><Button onClick={() => setAsk("mine")}>{L("Use this phone's data", "Pakai data HP ini")}</Button></>)}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
