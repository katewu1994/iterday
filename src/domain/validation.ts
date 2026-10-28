import { z } from 'zod';
import { epicTagColors } from './types';
export const epicTagColorSchema = z.enum(epicTagColors);
export const titleSchema = z
  .string()
  .trim()
  .min(1, 'Give this a title.')
  .max(240, 'Use 240 characters or fewer.');
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
export const dateSchema = z
  .string()
  .refine((value) => value === '' || isCalendarDate(value), 'Choose a valid calendar date.');
export const editorSchema = z.object({
  title: titleSchema,
  description: z.string().max(10000),
  parentId: z.string(),
  status: z.enum(['backlog', 'active', 'paused', 'completed']),
  taskStatus: z.enum(['todo', 'doing', 'done']),
  priority: z.enum(['low', 'medium', 'high']),
  dueDate: dateSchema,
  tagColor: epicTagColorSchema,
});
export type EditorValues = z.infer<typeof editorSchema>;
export function errorMessage(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error) {
    if (error.code === 'permission-denied')
      return 'Access was denied. Check the owner configuration and Security Rules. Your input has been kept.';
    if (error.code === 'unavailable' || error.code === 'deadline-exceeded')
      return 'The workspace is offline or unreachable. Reconnect and retry. Nothing was queued for later.';
  }
  return error instanceof Error
    ? error.message
    : 'The change could not be saved. Your input has been kept.';
}
