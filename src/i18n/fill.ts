/** Fill {name} placeholders. Unknown placeholders are left as they are. */
export function fill(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/** Headings: "Tier 1" never splits across lines, "B.Arch/B.Planning" may split at the slash. */
export const tie = (text: string) => text.replace(/ (?=\d)/g, '\u00a0').replace(/\//g, '/\u200b');
