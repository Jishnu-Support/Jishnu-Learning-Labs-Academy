import { z } from 'zod';

const profileBase = {
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(30),
  email: z.string().trim().email().max(254),
  address: z.string().trim().min(3).max(500),
};

export const profileUpdateSchema = z.object({
  ...profileBase,
  organizationName: z.string().trim().min(2).max(160).optional(),
});
