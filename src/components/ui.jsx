import { useState, useEffect, useRef } from "react";
import { X } from "lucide-react";
import { fullName, initials, avatarColor, lifespan } from "../lib/model";

export const Avatar = ({ p, size = 36, text = "text-xs", className = "" }) =>
  p.photo ? (
    <img src={p.photo} alt={fullName(p)} style={{ width: size, height: size }} className={`rounded-full object-cover flex-shrink-0 border border-gray-200 ${className}`} />
  ) : (
    <div style={{ width: size, height: size }} className={`rounded-full ${avatarColor(p.gender)} text-white flex items-center justify-center ${text} font-bold flex-shrink-0 ${className}`}>{initials(p)}</div>
  );

export const ringColor = (g) => (g === "male" ? "ring-blue-200" : g === "female" ? "ring-rose-200" : "ring-violet-200");

export const Field = ({ label, children }) => (
  <label className="block mb-3">
    <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">{label}</span>
    <div className="mt-1">{children}</div>
  </label>
);

export const TInput = (props) => (
  <input {...props} className={"w-full border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 " + (props.className || "")} />
);

export const TSelect = (props) => (
  <select {...props} className="w-full border border-gray-300 rounded-md px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400" />
);

export const Modal = ({ title, onClose, children }) => {
  const panelRef = useRef(null);
  useEffect(() => {
    // Focus the dialog on open, close on Escape, and hand focus back to
    // whatever opened it — keeps keyboard and screen-reader users oriented.
    const opener = document.activeElement;
    panelRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onMouseDown={onClose}>
      <div ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        className="bg-white rounded-xl shadow-2xl w-96 max-w-full max-h-full overflow-y-auto p-5 focus:outline-none"
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-gray-800">{title}</h3>
          <button aria-label="Close" onClick={onClose} className="p-2 -m-2 text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
};

export const PersonChipButton = ({ p, sub, onClick }) => (
  <button onClick={onClick} className="flex items-center gap-2.5 text-left px-2.5 py-2 rounded-lg hover:bg-gray-100 w-full">
    <Avatar p={p} size={34} />
    <div className="min-w-0">
      <div className="text-sm font-medium text-gray-800 truncate">{fullName(p)}</div>
      <div className="text-xs text-gray-500 truncate">{sub || lifespan(p)}</div>
    </div>
  </button>
);

export const PersonFormFields = ({ form, setForm, showRelation, showUnionFields }) => (
  <>
    {/* Middle name gets a narrower column — it's usually an initial. */}
    <div className="grid grid-cols-5 gap-2">
      <div className="col-span-2">
        <Field label="First name"><TInput value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} autoFocus /></Field>
      </div>
      <div className="col-span-1">
        <Field label="Middle"><TInput value={form.middleName ?? ""} onChange={(e) => setForm({ ...form, middleName: e.target.value })} /></Field>
      </div>
      <div className="col-span-2">
        <Field label="Last name"><TInput value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
      </div>
    </div>
    <Field label="Gender">
      <TSelect value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
        <option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
      </TSelect>
    </Field>
    <Field label="Birth date"><TInput type="date" value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} /></Field>
    {showRelation && (
      <Field label="Relationship">
        <TSelect value={form.relation} onChange={(e) => setForm({ ...form, relation: e.target.value })}>
          <option value="biological">Biological</option><option value="adopted">Adopted</option><option value="step">Step</option>
        </TSelect>
      </Field>
    )}
    {showUnionFields && (
      <>
        <Field label="Union status">
          <TSelect value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
            <option value="married">Married</option><option value="partner">Partners</option>
            <option value="divorced">Divorced</option><option value="widowed">Widowed</option>
          </TSelect>
        </Field>
        <Field label="Marriage date"><TInput type="date" value={form.marriageDate} onChange={(e) => setForm({ ...form, marriageDate: e.target.value })} /></Field>
      </>
    )}
  </>
);

export function PersonModalForm({ initial, onSubmit, submitLabel, showUnionFields, showRelation }) {
  const [form, setForm] = useState(initial);
  return (
    <div>
      <PersonFormFields form={form} setForm={setForm} showUnionFields={showUnionFields} showRelation={showRelation} />
      <div className="flex justify-end mt-2">
        <button onClick={() => onSubmit(form)} disabled={!form.firstName && !form.lastName}
          className="px-4 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-40">{submitLabel}</button>
      </div>
    </div>
  );
}

export function AddChildForm({ data, pid, onSubmit }) {
  const myUnions = data.unions.filter((u) => u.partners.includes(pid));
  const [form, setForm] = useState(() => ({
    firstName: "", middleName: "", lastName: "", gender: "female", birthDate: "", relation: "biological",
    unionId: myUnions[0]?.id || "__single__",
  }));
  const partnerName = (u) => {
    const other = u.partners.find((q) => q !== pid);
    return other ? fullName(data.people[other]) : "Single parent (no partner listed)";
  };
  return (
    <div>
      <Field label="Other parent">
        <TSelect value={form.unionId} onChange={(e) => setForm({ ...form, unionId: e.target.value })}>
          {myUnions.map((u) => <option key={u.id} value={u.id}>{partnerName(u)}</option>)}
          <option value="__single__">Unknown / not listed</option>
        </TSelect>
      </Field>
      <PersonFormFields form={form} setForm={setForm} showRelation />
      <div className="flex justify-end mt-2">
        <button onClick={() => onSubmit(form)} disabled={!form.firstName && !form.lastName}
          className="px-4 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-40">Add child</button>
      </div>
    </div>
  );
}

export function AddParentsForm({ onSubmit }) {
  const [form, setForm] = useState({ p1First: "", p1Last: "", p2First: "", p2Last: "" });
  return (
    <div>
      <p className="text-xs text-gray-500 mb-3">Fill in one or both parents. Leave one blank if unknown.</p>
      <Field label="Father — first / last name">
        <div className="grid grid-cols-2 gap-2">
          <TInput value={form.p1First} onChange={(e) => setForm({ ...form, p1First: e.target.value })} autoFocus />
          <TInput value={form.p1Last} onChange={(e) => setForm({ ...form, p1Last: e.target.value })} />
        </div>
      </Field>
      <Field label="Mother — first / last name">
        <div className="grid grid-cols-2 gap-2">
          <TInput value={form.p2First} onChange={(e) => setForm({ ...form, p2First: e.target.value })} />
          <TInput value={form.p2Last} onChange={(e) => setForm({ ...form, p2Last: e.target.value })} />
        </div>
      </Field>
      <div className="flex justify-end mt-2">
        <button onClick={() => onSubmit(form)} disabled={!form.p1First && !form.p1Last && !form.p2First && !form.p2Last}
          className="px-4 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-40">Add parents</button>
      </div>
    </div>
  );
}
