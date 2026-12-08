import { boxListResponseSchema, validateBoxRequestSchema, validateBoxResponseSchema } from '@fokak/shared';

export const listBoxesSchema = {
  response: {
    200: boxListResponseSchema,
  },
};

export const validateBoxSchema = {
  body: validateBoxRequestSchema,
  response: {
    200: validateBoxResponseSchema,
  },
};
