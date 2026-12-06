import { describe, expect, it } from 'vitest';
import { ConflictError, ForbiddenError } from '../src/errors.js';
import { PhotographerAuthService } from '../src/services/photographer-auth-service.js';
import type { Database } from '../src/services/service-common.js';

const userId = '11111111-1111-4111-8111-111111111111';
const studioA = '22222222-2222-4222-8222-222222222222';
const studioB = '33333333-3333-4333-8333-333333333333';

function makeService(activeStudioId: string | null = null) {
  const updates: unknown[][] = [];
  const database = {
    async query(sql: string, values: unknown[] = []) {
      if (sql.includes('FROM photographer_sessions ps') && sql.includes('JOIN users u')) {
        return { rows: [{ user_id: userId, email: 'photographer@example.com', display_name: 'Photographer', active_studio_id: activeStudioId }] };
      }
      if (sql.includes('FROM studio_members sm') && sql.includes('JOIN studios s')) {
        return { rows: [
          { membership_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', studio_id: studioA, studio_name: 'Studio A', role: 'owner' },
          { membership_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', studio_id: studioB, studio_name: 'Studio B', role: 'photographer' },
        ] };
      }
      if (sql.includes('UPDATE photographer_sessions')) {
        updates.push(values);
        return { rows: [{ id: 'session-1' }] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  } as unknown as Database;
  const passwords = { verify: async () => ({ userId }) };
  return { service: new PhotographerAuthService(database, passwords), updates };
}

describe('explicit photographer studio context', () => {
  it('does not silently choose a studio when the session has no active selection', async () => {
    const { service } = makeService(null);
    const state = await service.resolveSession('session-token');

    expect(state.activeStudio).toBeNull();
    expect(state.studios).toHaveLength(2);
    await expect(service.resolve('session-token')).rejects.toBeInstanceOf(ConflictError);
  });

  it('resolves the selected studio and its current membership role', async () => {
    const { service } = makeService(studioB);
    const context = await service.resolve('session-token');

    expect(context.studioId).toBe(studioB);
    expect(context.role).toBe('photographer');
    expect(context.membershipId).toBe('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  });

  it('allows a session to select only a studio where the user is a member', async () => {
    const { service, updates } = makeService(null);
    const context = await service.selectStudio('session-token', studioA);

    expect(context.studioId).toBe(studioA);
    expect(context.role).toBe('owner');
    expect(updates).toHaveLength(1);
  });

  it('rejects a studio outside the authenticated user membership set', async () => {
    const { service, updates } = makeService(null);
    await expect(service.selectStudio('session-token', '99999999-9999-4999-8999-999999999999'))
      .rejects.toBeInstanceOf(ForbiddenError);
    expect(updates).toHaveLength(0);
  });
});
