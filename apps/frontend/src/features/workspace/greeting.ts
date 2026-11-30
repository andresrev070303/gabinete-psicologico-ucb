export function greetingFor(now = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat('es-BO', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'America/La_Paz',
    }).format(now),
  );
  if (hour >= 6 && hour < 12) return 'Buenos días';
  if (hour >= 12 && hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}
