import { useState, useRef } from "react";
import { FileText, Image as ImageIcon, Paperclip, Trash2, Pencil, ExternalLink, Loader2 } from "lucide-react";
import * as api from "../lib/api";
import {
  uid, yr, RECORD_TYPES, recordTypeLabel, MAX_RECORDS, MAX_RECORD_MB, RECORD_MIME,
} from "../lib/model";
import { Field, TInput, TSelect } from "./ui";

const prettySize = (bytes) => {
  if (!bytes) return "";
  const mb = bytes / 1048576;
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

const stripExt = (name = "") => name.replace(/\.[^.]+$/, "");

export default function RecordsSection({ person, canEdit, onRecordUpload, updatePerson }) {
  const records = person.records ?? [];
  const fileRef = useRef();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState(null);   // record id being edited
  const [opening, setOpening] = useState(null);   // record id being opened

  const remaining = MAX_RECORDS - records.length;

  const setRecords = (next) => updatePerson(person.id, { records: next });

  const addFiles = async (e) => {
    const picked = [...(e.target.files ?? [])];
    e.target.value = "";
    if (!picked.length) return;
    setErr("");

    let files = picked;
    if (files.length > remaining) {
      setErr(`Only ${remaining} more record${remaining === 1 ? "" : "s"} fit (limit is ${MAX_RECORDS} per person) — keeping the first ${remaining}.`);
      files = files.slice(0, Math.max(0, remaining));
    }
    const tooBig = files.filter((f) => f.size > MAX_RECORD_MB * 1048576);
    const wrongType = files.filter((f) => f.type && !RECORD_MIME.includes(f.type));
    files = files.filter((f) => !tooBig.includes(f) && !wrongType.includes(f));

    if (tooBig.length) setErr(`${tooBig.length} file${tooBig.length === 1 ? " is" : "s are"} over ${MAX_RECORD_MB} MB and ${tooBig.length === 1 ? "was" : "were"} skipped.`);
    if (wrongType.length) setErr(`Only PDFs and images can be attached — skipped ${wrongType.map((f) => f.name).join(", ")}.`);
    if (!files.length) return;

    setBusy(true);
    try {
      const added = [];
      for (const f of files) {
        const id = uid();
        const path = await onRecordUpload(person.id, id, f);
        added.push({
          id, path, title: stripExt(f.name), type: "other", date: "", notes: "",
          fileName: f.name, mime: f.type || "", size: f.size,
        });
      }
      setRecords([...records, ...added]);
      if (added.length === 1) setEditing(added[0].id); // let them label it straight away
    } catch (e2) {
      setErr(e2.message || "Upload failed.");
    }
    setBusy(false);
  };

  const open = async (rec) => {
    setOpening(rec.id); setErr("");
    try {
      const url = await api.recordUrl(rec.path);
      window.open(url, "_blank", "noopener");
    } catch (e2) {
      setErr("Couldn't open that file — " + (e2.message || "try again."));
    }
    setOpening(null);
  };

  const patch = (id, fields) => setRecords(records.map((r) => (r.id === id ? { ...r, ...fields } : r)));

  const remove = (rec) => {
    if (!window.confirm(`Remove "${rec.title || rec.fileName}" from ${person.firstName || "this person"}'s records?`)) return;
    setRecords(records.filter((r) => r.id !== rec.id));
  };

  return (
    <>
      <input ref={fileRef} type="file" accept=".pdf,image/*" multiple className="hidden" onChange={addFiles} />
      {err && <p className="text-xs text-red-500 mb-2">{err}</p>}

      {records.length === 0 ? (
        <button
          onClick={() => canEdit && fileRef.current.click()}
          disabled={!canEdit || busy}
          className="w-full border-2 border-dashed border-gray-200 rounded-xl py-10 px-6 text-center transition-colors enabled:hover:border-blue-300 enabled:hover:bg-blue-50 enabled:cursor-pointer">
          <Paperclip size={26} className="mx-auto text-gray-300 mb-2" />
          <p className="text-sm text-gray-500">
            {canEdit
              ? "Attach a birth certificate, census page, marriage licence — PDFs or scans."
              : "No records attached yet."}
          </p>
        </button>
      ) : (
        <div className="divide-y divide-gray-100">
          {records.map((rec) => {
            const isPdf = (rec.mime || "").includes("pdf") || /\.pdf$/i.test(rec.fileName || "");
            const Icon = isPdf ? FileText : ImageIcon;
            return (
              <div key={rec.id} className="py-2.5">
                <div className="flex items-start gap-3">
                  <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${isPdf ? "bg-red-50 text-red-500" : "bg-blue-50 text-blue-500"}`}>
                    <Icon size={17} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <button onClick={() => open(rec)} className="text-sm font-medium text-gray-800 hover:text-blue-600 hover:underline text-left flex items-center gap-1">
                      <span className="truncate">{rec.title || rec.fileName || "Untitled record"}</span>
                      {opening === rec.id ? <Loader2 size={12} className="animate-spin flex-shrink-0" /> : <ExternalLink size={11} className="flex-shrink-0 opacity-50" />}
                    </button>
                    <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                      <span className="text-[10px] font-medium text-gray-600 bg-gray-100 rounded-full px-1.5 py-0.5">
                        {recordTypeLabel(rec.type)}
                      </span>
                      {rec.date && <span className="text-xs text-gray-500">{yr(rec.date)}</span>}
                      {rec.size ? <span className="text-xs text-gray-500">· {prettySize(rec.size)}</span> : null}
                    </div>
                    {rec.notes && <p className="text-xs text-gray-500 mt-1 whitespace-pre-wrap">{rec.notes}</p>}
                  </div>

                  {canEdit && (
                    <div className="flex gap-0.5 flex-shrink-0">
                      <button aria-label="Edit record details" title="Edit details" onClick={() => setEditing(editing === rec.id ? null : rec.id)}
                        className="p-2.5 text-gray-500 hover:text-blue-600 rounded hover:bg-gray-100"><Pencil size={14} /></button>
                      <button aria-label="Remove record" title="Remove" onClick={() => remove(rec)}
                        className="p-2.5 text-gray-500 hover:text-red-600 rounded hover:bg-gray-100"><Trash2 size={14} /></button>
                    </div>
                  )}
                </div>

                {canEdit && editing === rec.id && (
                  <div className="mt-2 ml-12 bg-gray-50 border border-gray-200 rounded-lg p-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
                      <Field label="Title">
                        <TInput value={rec.title ?? ""} onChange={(e) => patch(rec.id, { title: e.target.value })} placeholder="Birth certificate" />
                      </Field>
                      <Field label="Type">
                        <TSelect value={rec.type ?? "other"} onChange={(e) => patch(rec.id, { type: e.target.value })}>
                          {RECORD_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                        </TSelect>
                      </Field>
                      <Field label="Date on the record">
                        <TInput type="date" value={rec.date ?? ""} onChange={(e) => patch(rec.id, { date: e.target.value })} />
                      </Field>
                      <Field label="Notes">
                        <TInput value={rec.notes ?? ""} onChange={(e) => patch(rec.id, { notes: e.target.value })} placeholder="Where it came from, what it shows…" />
                      </Field>
                    </div>
                    <div className="flex justify-end">
                      <button onClick={() => setEditing(null)}
                        className="px-3 py-1 text-xs bg-blue-600 text-white rounded-lg hover:bg-blue-700">Done</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {canEdit && records.length > 0 && remaining > 0 && (
        <button onClick={() => fileRef.current.click()} disabled={busy}
          className="mt-3 flex items-center gap-1.5 text-xs text-blue-600 hover:underline disabled:opacity-50">
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Paperclip size={13} />}
          {busy ? "Uploading…" : "Attach another record"}
        </button>
      )}
      {busy && records.length === 0 && (
        <p className="text-xs text-gray-500 mt-2 flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" /> Uploading…</p>
      )}
    </>
  );
}
