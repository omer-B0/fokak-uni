import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/errors.js';
import { getProductBySlug, listProducts } from './service.js';
import { getProductBySlugSchema, listProductsSchema } from './schemas.js';

export async function registerProductRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get('/products', { schema: listProductsSchema }, async (request) => {
    const items = await listProducts(request.server.db);
    return { items };
  });

  server.get('/products/:slug', { schema: getProductBySlugSchema }, async (request) => {
    const product = await getProductBySlug(request.server.db, request.params.slug);
    if (!product) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    }
    return product;
  });
}
