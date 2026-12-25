import { z } from 'zod';
import { ValidationError } from '../errors.js';

const query = z.string().trim().max(200).refine((value) => !value.includes('\u0000'), 'Search text cannot contain control characters.').default('');
export const galleryFiltersSchema = z.object({
  q: query,
  visibility: z.enum(['all', 'published', 'unpublished']).default('all'),
  sort: z.enum(['newest', 'oldest', 'name_asc', 'name_desc']).default('newest'),
}).strict();
export const photoFiltersSchema = z.object({
  q: query,
  status: z.enum(['all', 'active', 'processing', 'failed']).default('all'),
  sort: z.enum(['position', 'newest', 'oldest', 'name_asc', 'name_desc']).default('position'),
}).strict();
export const clientPhotoFiltersSchema = photoFiltersSchema.omit({ status: true });
export type GalleryFilters = Partial<z.infer<typeof galleryFiltersSchema>>;
export type PhotoFilters = Partial<z.infer<typeof photoFiltersSchema>>;
export type ClientPhotoFilters = Partial<z.infer<typeof clientPhotoFiltersSchema>>;
export function galleryFilters(input: GalleryFilters) {
  const parsed = galleryFiltersSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('INVALID_FILTERS', 'Choose supported gallery filters and sorting.');
  return parsed.data;
}
export function photoFilters(input: PhotoFilters) {
  const parsed = photoFiltersSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('INVALID_FILTERS', 'Choose supported photo filters and sorting.');
  return parsed.data;
}
export const galleryOrder = { newest: 'g.created_at DESC, g.id', oldest: 'g.created_at ASC, g.id', name_asc: 'lower(g.name) ASC, g.id', name_desc: 'lower(g.name) DESC, g.id' } as const;
export const photoOrder = { position: 'p.position, p.id', newest: 'p.created_at DESC, p.id', oldest: 'p.created_at ASC, p.id', name_asc: 'lower(p.filename) ASC, p.id', name_desc: 'lower(p.filename) DESC, p.id' } as const;
export const clientPhotoOrder = { position: 'p.position, p.id', newest: 'p.created_at DESC, p.id', oldest: 'p.created_at ASC, p.id', name_asc: 'lower(p.filename) ASC, p.id', name_desc: 'lower(p.filename) DESC, p.id' } as const;

export function clientPhotoFilters(input: ClientPhotoFilters) {
  const parsed = clientPhotoFiltersSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('INVALID_FILTERS', 'Choose supported photo filters and sorting.');
  return parsed.data;
}
