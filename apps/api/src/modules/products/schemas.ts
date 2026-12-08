import { productDetailSchema, productListResponseSchema, productSlugParamsSchema } from '@fokak/shared';

export const listProductsSchema = {
  response: {
    200: productListResponseSchema,
  },
};

export const getProductBySlugSchema = {
  params: productSlugParamsSchema,
  response: {
    200: productDetailSchema,
  },
};
