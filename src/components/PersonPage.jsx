import { useState, useRef } from "react";
import { ChevronLeft, Pencil, Camera, Heart, Baby, ArrowUp, Trash2 } from "lucide-react";
import { fullName, lifespan, yr, relBadge, statusLabel, downscalePhoto } from "../lib/model";
import { Avatar, Field, TInput, TSelect, PersonChipButton } from "./ui";

// Defined at module scope — defining these inside PersonPage would recreate
// them on every keystroke, remounting the form and dropping input focus.
const Info = ({ label, value }) => value ? (
  <div>
    <div className="text-xs text-gray-400 uppercase tracking-wide">{label}</div>
    <div className="text-sm text-gray-700 mt-0.5">{value}</div>
  </div>
) : null;

const Section = ({ title, right, children }) => (
  <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
    <div className="flex items-center justify-between mb-3">
      <h3 className="text-sm font-semibold text-gray-700">{title}</h3>
      {right}
    </div>
    {children}
  </div>
);

export default function PersonPage({ person, tree, canEdit, onBack, onSelect, updatePerson, updateUnion, openModal, onPhotoUpload }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(person);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState("");
  const photoRef = useRef();

  const myUnions = tree.unions.filter((u) => u.partners.includes(person.id));
  const parentUnion = tree.unions.find((u) => u.children.some((c) => c.personId === person.id));
  const parents = parentUnion ? parentUnion.partners.map((id) => tree.people[id]).filter(Boolean) : [];
  const siblings = parentUnion
    ? parentUnion.children.filter((c) => c.personId !== person.id).map((c) => tree.people[c.personId]).filter(Boolean)
    : [];
  const childCount = myUnions.reduce((n, u) => n + u.children.length, 0);
  const spouseCount = myUnions.filter((u) => u.partners.length === 2).length;

  const save = () => { updatePerson(person.id, form); setEditing(false); };

  const onPhoto = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    setPhotoBusy(true); setPhotoErr("");
    try {
      const blob = await downscalePhoto(f);
      await onPhotoUpload(person.id, blob);
    } catch (err) {
      setPhotoErr("Photo upload failed — try again.");
    }
    setPhotoBusy(false);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-gray-100">
      <div className="max-w-3xl mx-auto px-6 py-5">
        <button onClick={onBack} className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900 mb-4">
          <ChevronLeft size={16} /> Back to tree
        </button>

        {/* Header card */}
        <div className="bg-white rounded-xl border border-gray-200 p-6 mb-4 flex flex-col sm:flex-row items-center sm:items-start gap-5">
          <div className="relative flex-shrink-0">
            <Avatar p={person} size={96} text="text-2xl" />
            {canEdit && (
              <button title={person.photo ? "Change photo" : "Add photo"} onClick={() => photoRef.current.click()} disabled={photoBusy}
                className="absolute -bottom-1 -right-1 bg-white border border-gray-300 rounded-full p-1.5 shadow-sm hover:bg-gray-50 text-gray-600 disabled:opacity-50">
                <Camera size={14} />
              </button>
            )}
            <input ref={photoRef} type="file" accept="image/*" className="hidden" onChange={onPhoto} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-gray-800">{fullName(person)}</h2>
                <div className="text-sm text-gray-500 mt-0.5">
                  {[lifespan(person), person.occupation, person.deathDate ? "Deceased" : ""].filter(Boolean).join(" · ")}
                </div>
              </div>
              {canEdit && !editing && (
                <button onClick={() => { setForm(person); setEditing(true); }}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 flex-shrink-0">
                  <Pencil size={13} /> Edit
                </button>
              )}
            </div>
            <div className="flex gap-4 mt-3 text-xs text-gray-500">
              <span>{parents.length} parent{parents.length !== 1 ? "s" : ""}</span>
              <span>{spouseCount} spouse{spouseCount !== 1 ? "s" : ""}</span>
              <span>{childCount} child{childCount !== 1 ? "ren" : ""}</span>
              <span>{siblings.length} sibling{siblings.length !== 1 ? "s" : ""}</span>
            </div>
            {photoBusy && <div className="text-xs text-gray-400 mt-2">Uploading photo…</div>}
            {photoErr && <div className="text-xs text-red-500 mt-2">{photoErr}</div>}
            {canEdit && person.photo && !photoBusy && (
              <button onClick={() => updatePerson(person.id, { photo: "" })} className="text-xs text-gray-400 hover:text-red-500 mt-2">Remove photo</button>
            )}
          </div>
        </div>

        {editing ? (
          <Section title="Edit details">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
              <Field label="First name"><TInput value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></Field>
              <Field label="Last name"><TInput value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
              <Field label="Gender">
                <TSelect value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                  <option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
                </TSelect>
              </Field>
              <Field label="Occupation"><TInput value={form.occupation} onChange={(e) => setForm({ ...form, occupation: e.target.value })} /></Field>
              <Field label="Birth date"><TInput type="date" value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} /></Field>
              <Field label="Birthplace"><TInput value={form.birthPlace} onChange={(e) => setForm({ ...form, birthPlace: e.target.value })} /></Field>
              <Field label="Death date"><TInput type="date" value={form.deathDate} onChange={(e) => setForm({ ...form, deathDate: e.target.value })} /></Field>
              {form.deathDate ? <Field label="Cause of death"><TInput value={form.causeOfDeath} onChange={(e) => setForm({ ...form, causeOfDeath: e.target.value })} /></Field> : <div />}
            </div>
            <Field label="About (blurb / life story)">
              <textarea value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} rows={5}
                placeholder="Write a short biography — who they were, what they loved, stories worth remembering…"
                className="w-full border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </Field>
            <Field label="Notes (private research notes)">
              <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2}
                className="w-full border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </Field>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(false)} className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
              <button onClick={save} className="px-4 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">Save</button>
            </div>
          </Section>
        ) : (
          <>
            <Section title="About">
              {person.bio ? (
                <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">{person.bio}</p>
              ) : (
                <p className="text-sm text-gray-400">
                  No biography yet{canEdit ? ` — click Edit to write a blurb about ${person.firstName || "this person"}.` : "."}
                </p>
              )}
            </Section>
            <Section title="Details">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Info label="Born" value={[person.birthDate, person.birthPlace].filter(Boolean).join(" · ")} />
                <Info label="Died" value={[person.deathDate, person.causeOfDeath].filter(Boolean).join(" · ")} />
                <Info label="Occupation" value={person.occupation} />
                <Info label="Notes" value={person.notes} />
              </div>
              {!person.birthDate && !person.deathDate && !person.occupation && !person.notes && (
                <p className="text-sm text-gray-400">No details yet.</p>
              )}
            </Section>
          </>
        )}

        {/* Family */}
        <Section title="Family">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
            {parents.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Parents</h4>
                {parents.map((p) => <PersonChipButton key={p.id} p={p} onClick={() => onSelect(p.id)} />)}
              </div>
            )}
            {siblings.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Siblings</h4>
                {siblings.map((p) => <PersonChipButton key={p.id} p={p} onClick={() => onSelect(p.id)} />)}
              </div>
            )}
          </div>
          {myUnions.length > 0 && (
            <div className="mt-4">
              <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Spouses & partners</h4>
              {myUnions.map((u) => {
                const otherId = u.partners.find((q) => q !== person.id);
                const other = otherId ? tree.people[otherId] : null;
                return (
                  <div key={u.id} className="mb-2 border border-gray-100 rounded-lg p-2 flex flex-wrap items-center gap-2">
                    <div className="flex-1 min-w-48">
                      {other ? <PersonChipButton p={other} onClick={() => onSelect(other.id)} sub={statusLabel[u.status] + (u.marriageDate ? ` · m. ${yr(u.marriageDate)}` : "")} />
                        : <div className="text-sm text-gray-400 px-2 py-1">Unknown partner</div>}
                    </div>
                    {canEdit && (
                      <div className="flex gap-2 w-full sm:w-64 sm:flex-shrink-0">
                        <TSelect value={u.status} onChange={(e) => updateUnion(u.id, { status: e.target.value })}>
                          <option value="married">Married</option><option value="partner">Partners</option>
                          <option value="divorced">Divorced</option><option value="widowed">Widowed</option>
                        </TSelect>
                        <TInput type="date" value={u.marriageDate} title="Marriage date" onChange={(e) => updateUnion(u.id, { marriageDate: e.target.value })} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {childCount > 0 && (
            <div className="mt-4">
              <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Children</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
                {myUnions.map((u) =>
                  u.children.map((c) => {
                    const kid = tree.people[c.personId]; if (!kid) return null;
                    const otherId = u.partners.find((q) => q !== person.id);
                    const withName = otherId ? `with ${fullName(tree.people[otherId])}` : "";
                    return <PersonChipButton key={c.personId} p={kid} onClick={() => onSelect(kid.id)} sub={[relBadge[c.relation], withName].filter(Boolean).join(" · ")} />;
                  })
                )}
              </div>
            </div>
          )}
        </Section>

        {/* Actions */}
        {canEdit && (
          <div className="flex flex-wrap gap-2 pb-8">
            <button onClick={() => openModal({ type: "addSpouse", pid: person.id })}
              className="flex items-center gap-1.5 px-3 py-2 text-sm border border-gray-300 bg-white rounded-lg hover:bg-gray-50 text-gray-700"><Heart size={14} /> Add spouse</button>
            <button onClick={() => openModal({ type: "addChild" })}
              className="flex items-center gap-1.5 px-3 py-2 text-sm border border-gray-300 bg-white rounded-lg hover:bg-gray-50 text-gray-700"><Baby size={14} /> Add child</button>
            <button onClick={() => openModal({ type: "addParents" })} disabled={parents.length > 0}
              className="flex items-center gap-1.5 px-3 py-2 text-sm border border-gray-300 bg-white rounded-lg hover:bg-gray-50 text-gray-700 disabled:opacity-40"><ArrowUp size={14} /> Add parents</button>
            <div className="flex-1" />
            <button onClick={() => openModal({ type: "confirmDelete", pid: person.id })}
              className="flex items-center gap-1.5 px-3 py-2 text-sm border border-red-200 bg-white text-red-600 rounded-lg hover:bg-red-50"><Trash2 size={14} /> Remove from tree</button>
          </div>
        )}
      </div>
    </div>
  );
}
