"use client";

import { useState } from "react";
import type { QuoteTemplate } from "@/lib/types";
import { STARTER_TEMPLATES, templateToFields, type TemplateFields } from "@/lib/quotes/templates";

const empty: TemplateFields = { template_name: "", roof_type: "", job_type: "", roof_report_template: "", scope_of_works_template: "", guarantee_override: "", exclusions_override: "", terms_override: "" };
const fields: Array<{ key: keyof TemplateFields; label: string; multiline?: boolean; required?: boolean }> = [
  { key: "template_name", label: "Template name", required: true }, { key: "roof_type", label: "Roofing system", required: true },
  { key: "job_type", label: "Type of work" }, { key: "roof_report_template", label: "Roof report", multiline: true },
  { key: "scope_of_works_template", label: "Scope of works", multiline: true, required: true },
  { key: "guarantee_override", label: "Guarantee", multiline: true }, { key: "exclusions_override", label: "Exclusions", multiline: true },
  { key: "terms_override", label: "Terms", multiline: true }
];

export function QuoteTemplateLibrary({ initialTemplates }: { initialTemplates: QuoteTemplate[] }) {
  const [saved, setSaved] = useState(initialTemplates);
  const [selected, setSelected] = useState("");
  const [form, setForm] = useState<TemplateFields>(empty);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const chosen = [...STARTER_TEMPLATES, ...saved].find((item) => item.id === selected);
  const isStarter = Boolean(chosen && chosen.id.startsWith("starter-"));

  function choose(id: string) {
    const template = [...STARTER_TEMPLATES, ...saved].find((item) => item.id === id);
    setSelected(id); setForm(template ? templateToFields(template) : { ...empty }); setMessage("");
  }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setMessage("");
    try {
      const editing = Boolean(chosen && !isStarter);
      const response = await fetch("/api/settings/quote-templates", { method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(editing ? { id: chosen!.id, template: form } : form) });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "Unable to save template.");
      const template = result.template as QuoteTemplate;
      setSaved((current) => [...current.filter((item) => item.id !== template.id), template]);
      setSelected(template.id); setForm(templateToFields(template)); setMessage("Template saved.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to save template."); }
    finally { setSaving(false); }
  }
  return <div className="space-y-5">
    <div><label className="label" htmlFor="template-select">Choose a template</label>
      <select className="field" id="template-select" value={selected} onChange={(event) => choose(event.target.value)}>
        <option value="">New blank template</option>
        <optgroup label="Starter examples">{STARTER_TEMPLATES.map((item) => <option key={item.id} value={item.id}>{item.roof_type} — {item.template_name}</option>)}</optgroup>
        <optgroup label="Your saved templates">{saved.map((item) => <option key={item.id} value={item.id}>{item.roof_type} — {item.template_name}</option>)}</optgroup>
      </select>
      <p className="mt-2 text-sm text-[var(--text-muted)]">Starter examples are editable starting points. Check their wording for each job; prices are entered on the quote.</p>
    </div>
    <form className="grid gap-4 md:grid-cols-2" onSubmit={save}>
      {fields.map(({ key, label, multiline, required }) => <div key={key} className={multiline ? "md:col-span-2" : ""}>
        <label className="label" htmlFor={`template-${key}`}>{label}</label>
        {multiline ? <textarea id={`template-${key}`} className="field min-h-28" required={required} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /> : <input id={`template-${key}`} className="field" required={required} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />}
      </div>)}
      <div className="md:col-span-2"><button className="button-primary" type="submit" disabled={saving}>{saving ? "Saving..." : isStarter ? "Save Editable Copy" : "Save Template"}</button></div>
    </form>
    {message ? <p aria-live="polite" className="text-sm text-[var(--text)]">{message}</p> : null}
  </div>;
}
