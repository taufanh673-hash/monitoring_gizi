export function employeeAgeAtDate(birthDate, examinationDate) {
  const parseDate = (value) => {
    const match = String(value || '').match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/);
    if (!match) return null;
    const parsed = new Date(`${match[1]}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === match[1] ? parsed : null;
  };
  const birth = parseDate(birthDate);
  const exam = parseDate(examinationDate);
  if (!birth || !exam || birth > exam) return null;
  const beforeBirthday = exam.getUTCMonth() < birth.getUTCMonth()
    || (exam.getUTCMonth() === birth.getUTCMonth() && exam.getUTCDate() < birth.getUTCDate());
  return exam.getUTCFullYear() - birth.getUTCFullYear() - Number(beforeBirthday);
}
