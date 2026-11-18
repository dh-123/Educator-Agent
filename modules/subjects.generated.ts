export const subjectIds = ["chemistry","electricity","mechanics"] as const;
export type Subject = typeof subjectIds[number];
