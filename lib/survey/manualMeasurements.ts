const SUMMARY_PREFIX = "Calculated: ";
const NOTES_PREFIX = "Manual notes: ";

export function manualMeasurementNotes(value: string | null | undefined): string {
  const text = value ?? "";
  if (!text.startsWith(SUMMARY_PREFIX)) return text;
  const marker = `\n${NOTES_PREFIX}`;
  const index = text.indexOf(marker);
  return index < 0 ? "" : text.slice(index + marker.length);
}

export function combineSurveyMeasurements(summary: string, notes: string): string {
  const manual = notes.trim();
  if (!summary) return manual;
  return `${SUMMARY_PREFIX}${summary}${manual ? `\n${NOTES_PREFIX}${manual}` : ""}`;
}
