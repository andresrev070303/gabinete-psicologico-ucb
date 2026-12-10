export type Holiday = Readonly<{
  id: string;
  date: string;
  name: string;
  scope: 'national' | 'departmental';
  department: string | null;
}>;

// Departmental anniversaries complement Google's country-wide iCalendar feed.
// Reference: https://support.google.com/business/answer/6333474?hl=es (BO).
// These are anniversary dates, not a calculation of future legal transfers.
const anniversaries = [
  ['02-10', 'Oruro'],
  ['04-15', 'Tarija'],
  ['05-25', 'Chuquisaca'],
  ['07-16', 'La Paz'],
  ['09-14', 'Cochabamba'],
  ['09-24', 'Santa Cruz'],
  ['09-24', 'Pando'],
  ['11-10', 'Potosí'],
  ['11-18', 'Beni'],
] as const;

export function departmentalHolidays(year: number): readonly Holiday[] {
  const prefix = String(year).padStart(4, '0');
  const items: Holiday[] = anniversaries.map(([day, department]) => ({
    id: `departmental:${prefix}:${department}`,
    date: `${prefix}-${day}`,
    name: `Aniversario de ${department}`,
    scope: 'departmental',
    department,
  }));
  // Exceptional dates verified for 2026, never projected into another year.
  // https://mintrabajo.gob.bo/index.php/lista-comunicados-page/page/2/
  // https://www.gacetaoficialdebolivia.gob.bo/normas/listadonor/11/page%3A2
  if (year === 2026)
    for (const department of ['Santa Cruz', 'Pando'])
      items.push({
        id: `departmental:2026:additional:${department}`,
        date: '2026-09-25',
        name: `Feriado departamental adicional de ${department}`,
        scope: 'departmental',
        department,
      });
  return items;
}
