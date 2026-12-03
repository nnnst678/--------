import { parseIntInRange } from '../lib/validate.js';

export function paginate(query, { maxLimit = 50, defLimit = 20 } = {}) {
  const page = parseIntInRange(query.page, { min: 1, max: 100000, def: 1, field: 'page' });
  const limit = parseIntInRange(query.limit, { min: 1, max: maxLimit, def: defLimit, field: 'limit' });
  return { page, limit, offset: (page - 1) * limit };
}

export const pageResult = ({ items, total }, { page, limit }) => ({
  items,
  page,
  limit,
  total,
  pages: Math.max(1, Math.ceil(total / limit)),
});
