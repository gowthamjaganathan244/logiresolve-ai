import { z } from 'zod';
import { TRACKING_ID_RE } from '@/lib/api/contracts';

/** Client-side form schemas. The API validates again on the server; these only give fast feedback. */
export const normaliseTrackingId = (v: string) => v.trim().toUpperCase().replace(/\s+/g, '');
export const trackingIdField = z
  .string()
  .transform(normaliseTrackingId)
  .refine((v) => v.length > 0, 'Enter a tracking number to continue.')
  .refine((v) => v.length === 0 || TRACKING_ID_RE.test(v), 'Tracking numbers start with AU followed by 6 digits, like AU938472.');
export const trackSchema = z.object({ id: trackingIdField });

export const noteSchema = z.object({
  text: z.string().trim().min(1, 'Write a note first.').max(2000, 'Notes are limited to 2,000 characters.'),
});
export const reopenSchema = z.object({ reason: z.string().trim().min(1, 'Give a reason for reopening.').max(500) });
export const resolveSchema = z.object({ code: z.string().min(1, 'Choose a resolution.'), note: z.string().max(1000) });
export const escalateSchema = z.object({ reason: z.string().min(1), note: z.string().max(400) });
export const rejectSchema = z.object({ reason: z.string().max(500) });
export const wrapUpSchema = z.object({
  disposition: z.string().min(1, 'Choose a disposition code.'),
  caseId: z.string(),
  note: z.string().max(1000),
});
export const postcodeSchema = z
  .string()
  .trim()
  .regex(/^\d{4}$/, 'Enter the 4-digit delivery postcode.');
