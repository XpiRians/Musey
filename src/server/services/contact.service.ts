import type { SupabaseClient } from '@supabase/supabase-js';
import type { ContactItem } from '@/contracts';
import { getPublicProfileDetails } from './discovery.service';
import { fetchVisibleProfilesMap } from './privacy.service';

interface ContactRow {
  contact_user_id: string;
  created_at: string;
}

export async function listMyContacts(
  supabase: SupabaseClient,
  ownerId: string,
): Promise<
  | { ok: true; data: ContactItem[] }
  | { ok: false; code: 'INTERNAL_ERROR'; message: string; details?: unknown }
> {
  const { data: contactRows, error } = await supabase
    .from('contacts')
    .select('contact_user_id, created_at')
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: false });

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message:
        'Contacts unavailable. Verify database migration 0002 has been applied.',
      details: error.message,
    };
  }

  const rows = (contactRows ?? []) as ContactRow[];
  if (rows.length === 0) {
    return { ok: true, data: [] };
  }

  const ids = rows.map((r) => r.contact_user_id);
  const profileMap = await fetchVisibleProfilesMap(supabase, ids);

  const items: ContactItem[] = [];
  for (const row of rows) {
    const user = profileMap.get(row.contact_user_id);
    if (user) {
      items.push({
        contactUserId: row.contact_user_id,
        createdAt: row.created_at,
        user,
      });
    }
  }

  return { ok: true, data: items };
}

export async function addContact(
  supabase: SupabaseClient,
  ownerId: string,
  contactUserId: string,
): Promise<
  | { ok: true; data: ContactItem }
  | {
      ok: false;
      code: 'VALIDATION_ERROR' | 'NOT_FOUND' | 'INTERNAL_ERROR';
      message: string;
      details?: unknown;
    }
> {
  if (ownerId === contactUserId) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'You cannot add yourself to contacts.',
    };
  }

  const target = await getPublicProfileDetails(supabase, ownerId, contactUserId);
  if (!target.ok) {
    return target;
  }

  const { data, error } = await supabase
    .from('contacts')
    .upsert(
      {
        owner_id: ownerId,
        contact_user_id: contactUserId,
      },
      { onConflict: 'owner_id,contact_user_id' },
    )
    .select('contact_user_id, created_at')
    .single();

  if (error || !data) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not save contact.',
      details: error?.message,
    };
  }

  return {
    ok: true,
    data: {
      contactUserId: data.contact_user_id,
      createdAt: data.created_at,
      user: target.data.user,
    },
  };
}

export async function removeContact(
  supabase: SupabaseClient,
  ownerId: string,
  contactUserId: string,
): Promise<
  | { ok: true; data: { removed: true; contactUserId: string } }
  | { ok: false; code: 'INTERNAL_ERROR'; message: string; details?: unknown }
> {
  const { error } = await supabase
    .from('contacts')
    .delete()
    .eq('owner_id', ownerId)
    .eq('contact_user_id', contactUserId);

  if (error) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'Could not remove contact.',
      details: error.message,
    };
  }

  return {
    ok: true,
    data: { removed: true, contactUserId },
  };
}
