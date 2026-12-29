import { isCalendarDate } from './calendar';
export { isCalendarDate };
import { z } from 'zod';
import { epicTagColors } from './types';
export const epicTagColorSchema = z.enum(epicTagColors);
export const titleSchema = z
  .string()
  .trim()
  .min(1, 'Give this a title.')
  .max(240, 'Use 240 characters or fewer.');
export const dateSchema = z
  .string()
  .refine((value) => value === '' || isCalendarDate(value), 'Choose a valid calendar date.');
export const editorSchema = z.object({
  title: titleSchema,
  description: z.string().max(10000, 'Use 10,000 characters or fewer.'),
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
      return 'Access denied. Check your account status and workspace permissions.';
    if (error.code === 'unavailable' || error.code === 'deadline-exceeded')
      return 'The workspace is offline or unreachable. Reconnect and retry. Nothing was queued for later.';
  }
  return error instanceof Error
    ? error.message
    : 'The change could not be saved. Your input has been kept.';
}
