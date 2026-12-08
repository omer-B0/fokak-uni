import { z } from 'zod';
import {
  cashSessionSchema,
  closeCashSessionRequestSchema,
  createPosSaleRequestSchema,
  createPosSaleResponseSchema,
  openCashSessionRequestSchema,
} from '@fokak/shared';
import { stockLevelRowSchema } from '../inventory/adminSchemas.js';

export const boothLocationSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
});

export const listBoothLocationsSchema = {
  response: { 200: z.object({ items: z.array(boothLocationSchema) }) },
};

export const cashSessionIdParamsSchema = z.object({ id: z.string().uuid() });

export const locationIdQuerySchema = z.object({ locationId: z.string().uuid() });

export const openCashSessionSchema = {
  body: openCashSessionRequestSchema,
  response: { 201: cashSessionSchema },
};

export const currentCashSessionSchema = {
  querystring: locationIdQuerySchema,
  response: { 200: z.object({ session: cashSessionSchema.nullable() }) },
};

export const closeCashSessionSchema = {
  params: cashSessionIdParamsSchema,
  body: closeCashSessionRequestSchema,
  response: { 200: cashSessionSchema },
};

export const getStockForStaffSchema = {
  querystring: locationIdQuerySchema,
  response: { 200: z.object({ items: z.array(stockLevelRowSchema) }) },
};

export const recordSaleSchema = {
  body: createPosSaleRequestSchema,
  response: { 201: createPosSaleResponseSchema },
};
