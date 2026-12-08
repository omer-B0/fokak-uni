import { legalPageIdSchema, legalPageSchema, publicSettingsSchema } from '@fokak/shared';
import { z } from 'zod';

export const getPublicSettingsSchema = { response: { 200: publicSettingsSchema } };

export const legalPageParamsSchema = z.object({ page: legalPageIdSchema });
export const getLegalPageSchema = { params: legalPageParamsSchema, response: { 200: legalPageSchema } };

export const settingSchema = z.object({
  key: z.string(),
  value: z.unknown(),
  updatedAt: z.string(),
});

export const listSettingsSchema = {
  response: { 200: z.object({ items: z.array(settingSchema) }) },
};

export const settingKeyParamsSchema = z.object({ key: z.string().min(1).max(200) });

export const getSettingSchema = {
  params: settingKeyParamsSchema,
  response: { 200: settingSchema },
};

export const upsertSettingBodySchema = z.object({
  value: z.unknown(),
});

export const upsertSettingSchema = {
  params: settingKeyParamsSchema,
  body: upsertSettingBodySchema,
  response: { 200: settingSchema },
};

// PUT /admin/settings — several keys at once, all or nothing (the Break-Even Calculator).
export const upsertSettingsBodySchema = z.object({
  values: z
    .record(z.string().min(1).max(200), z.unknown())
    .refine((values) => Object.keys(values).length >= 1 && Object.keys(values).length <= 50, 'Send between 1 and 50 settings.'),
});

export const upsertSettingsSchema = {
  body: upsertSettingsBodySchema,
  response: { 200: z.object({ items: z.array(settingSchema) }) },
};

export const deleteSettingSchema = {
  params: settingKeyParamsSchema,
};
