import type { BoxSizeSummary, ValidateBoxRequest, ValidateBoxResponse } from '@fokak/shared';
import type { Db, Queryable } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { validateBoxComposition, type VariantLookup } from './composition.js';
import { priceBox } from './pricing.js';
import {
  deleteBoxSizeById,
  findActiveBoxSizes,
  findAllBoxSizesAdmin,
  findBoxSizeById,
  findVariantsForBoxValidation,
  insertBoxSize,
  updateBoxSizeById,
} from './repository.js';
import type { createBoxSizeBodySchema, updateBoxSizeBodySchema } from './adminSchemas.js';
import type { z } from 'zod';

function toBoxSizeSummary(row: Awaited<ReturnType<typeof findActiveBoxSizes>>[number]): BoxSizeSummary {
  return {
    id: row.id,
    nameEn: row.nameEn,
    nameAr: row.nameAr,
    slug: row.slug,
    capacity: row.capacity,
    basePriceMinor: row.basePriceMinor,
    minPerVariant: row.minPerVariant,
    maxPerVariant: row.maxPerVariant,
    requireFull: row.requireFull,
  };
}

export async function listBoxSizes(db: Db): Promise<BoxSizeSummary[]> {
  const rows = await findActiveBoxSizes(db);
  return rows.map(toBoxSizeSummary);
}

export async function validateBoxSelection(
  db: Db,
  request: ValidateBoxRequest,
): Promise<ValidateBoxResponse> {
  const boxSize = await findBoxSizeById(db, request.boxSizeId);
  if (!boxSize) {
    throw new AppError(404, 'BOX_SIZE_NOT_FOUND', 'Box size not found');
  }

  const variantIds = Array.from(new Set(request.items.map((item) => item.flavorVariantId)));
  const variantRows = await findVariantsForBoxValidation(db, variantIds);
  const variantsById = new Map<string, VariantLookup>(
    variantRows.map((row) => [row.id, { isBoxEligible: row.isBoxEligible, status: row.status }]),
  );

  const composition = validateBoxComposition(
    {
      capacity: boxSize.capacity,
      minPerVariant: boxSize.minPerVariant,
      maxPerVariant: boxSize.maxPerVariant,
      requireFull: boxSize.requireFull,
    },
    request.items,
    variantsById,
  );

  const surchargeById = new Map(variantRows.map((row) => [row.id, row.boxSurchargeMinor]));
  const priceMinor = composition.valid
    ? priceBox(boxSize.pricingMode, { basePriceMinor: boxSize.basePriceMinor }, composition, (id) => surchargeById.get(id) ?? 0)
    : null;

  return {
    valid: composition.valid,
    errors: composition.errors,
    capacity: boxSize.capacity,
    totalQuantity: composition.totalQuantity,
    priceMinor,
  };
}

// --- Admin ---

function serializeBoxSize(row: Awaited<ReturnType<typeof insertBoxSize>>) {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export async function listBoxSizesAdmin(db: Queryable) {
  const rows = await findAllBoxSizesAdmin(db);
  return rows.map(serializeBoxSize);
}

export async function createBoxSizeAdmin(db: Queryable, input: z.infer<typeof createBoxSizeBodySchema>) {
  const row = await insertBoxSize(db, {
    nameEn: input.nameEn,
    nameAr: input.nameAr,
    slug: input.slug,
    capacity: input.capacity,
    pricingMode: input.pricingMode,
    basePriceMinor: input.basePriceMinor,
    minPerVariant: input.minPerVariant,
    maxPerVariant: input.maxPerVariant,
    requireFull: input.requireFull,
    isActive: input.isActive,
  });
  return serializeBoxSize(row);
}

export async function updateBoxSizeAdmin(
  db: Queryable,
  id: string,
  input: z.infer<typeof updateBoxSizeBodySchema>,
) {
  const row = await updateBoxSizeById(db, id, input);
  if (!row) throw new AppError(404, 'BOX_SIZE_NOT_FOUND', 'Box size not found');
  return serializeBoxSize(row);
}

export async function deleteBoxSizeAdmin(db: Queryable, id: string) {
  const deleted = await deleteBoxSizeById(db, id);
  if (!deleted) throw new AppError(404, 'BOX_SIZE_NOT_FOUND', 'Box size not found');
}
