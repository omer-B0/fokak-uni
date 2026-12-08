// Team Cookie vs Team Brownie: which team a product counts for is an EXPLICIT FIELD (the product's own `team`,
// else its category's). It used to be keyed on category and product slugs; slugs turned out to be hand-edited in the
// admin, so since 2026-09-22 they are web addresses only.
export type Team = 'COOKIE' | 'BROWNIE' | 'BOTH';
