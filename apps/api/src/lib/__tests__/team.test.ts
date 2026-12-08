import { describe, expect, it } from 'vitest';
import { classifyOrderTeam } from '../team.js';

describe('classifyOrderTeam', () => {
  it('picks the clear leader', () => {
    expect(classifyOrderTeam(3, 0, 0)).toBe('cookie');
    expect(classifyOrderTeam(0, 5, 0)).toBe('brownie');
    expect(classifyOrderTeam(0, 0, 2)).toBe('both');
    expect(classifyOrderTeam(1, 3, 0)).toBe('brownie');
  });

  it('returns null for an order with no cookie/brownie/both units at all', () => {
    expect(classifyOrderTeam(0, 0, 0)).toBeNull();
  });

  it('returns null on a genuine tie rather than fabricating a pick', () => {
    expect(classifyOrderTeam(4, 4, 0)).toBeNull();
    expect(classifyOrderTeam(2, 2, 2)).toBeNull();
    expect(classifyOrderTeam(0, 3, 3)).toBeNull();
  });
});
