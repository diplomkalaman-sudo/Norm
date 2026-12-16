export const workloadColumns = ['lecture', 'lab', 'practice', 'selfStudy'] as const;
export type WorkloadColumn = typeof workloadColumns[number];
export type CreditWorkload = Partial<Record<WorkloadColumn, number>>;

export function parseCreditWorkload(value: string): CreditWorkload {
  const match = /^\s*\(?\s*(\d{1,2}|_+)\s*\/\s*(\d{1,2}|_+)\s*\/\s*(\d{1,2}|_+)\s*\/\s*(\d{1,2}|_+)\s*\)?\s*$/.exec(value);
  if (!match) return {};
  const entries = workloadColumns.flatMap((column, index) => /^\d+$/.test(match[index + 1]) ? [[column, Number(match[index + 1])] as const] : []);
  return Object.fromEntries(entries);
}

export function lessonAvailability(credits: CreditWorkload, contactHours?: readonly number[]) {
  const amount = (column: WorkloadColumn, index: number) => {
    const value = credits[column] ?? contactHours?.[index];
    return value === undefined ? undefined : value > 0;
  };
  return {
    lecture: amount('lecture', 0),
    lab: amount('lab', 1),
    practice: amount('practice', 2),
    selfStudy: credits.selfStudy === undefined ? undefined : credits.selfStudy > 0,
  };
}
