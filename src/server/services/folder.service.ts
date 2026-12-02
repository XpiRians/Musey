import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChatFolderDto, ConversationType } from '@/contracts';

interface FolderRow {
  id: string;
  user_id: string;
  title: string;
  icon: string;
  sort_order: number;
  include_types: ConversationType[] | null;
}

interface FolderItemRow {
  folder_id: string;
  conversation_id: string;
}

export async function listChatFolders(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ ok: true; data: ChatFolderDto[] } | { ok: false; code: 'INTERNAL_ERROR'; message: string }> {
  const foldersRes = await supabase
    .from('chat_folders')
    .select('id, user_id, title, icon, sort_order, include_types')
    .eq('user_id', userId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (foldersRes.error) {
    if (foldersRes.error.code === '42P01') {
      return { ok: true, data: [] };
    }
    return { ok: false, code: 'INTERNAL_ERROR', message: 'Could not load chat folders.' };
  }

  const folders = (foldersRes.data ?? []) as FolderRow[];
  if (folders.length === 0) {
    return { ok: true, data: [] };
  }

  const itemsRes = await supabase
    .from('chat_folder_items')
    .select('folder_id, conversation_id')
    .in(
      'folder_id',
      folders.map((f) => f.id),
    );

  const byFolder = new Map<string, string[]>();
  if (!itemsRes.error && Array.isArray(itemsRes.data)) {
    for (const row of itemsRes.data as FolderItemRow[]) {
      const list = byFolder.get(row.folder_id) ?? [];
      list.push(row.conversation_id);
      byFolder.set(row.folder_id, list);
    }
  }

  return {
    ok: true,
    data: folders.map((f) => ({
      id: f.id,
      title: f.title,
      icon: f.icon,
      sortOrder: f.sort_order,
      includeTypes: f.include_types ?? [],
      conversationIds: byFolder.get(f.id) ?? [],
    })),
  };
}

export async function createChatFolder(
  supabase: SupabaseClient,
  userId: string,
  input: {
    title: string;
    icon?: string;
    includeTypes?: ConversationType[];
    conversationIds?: string[];
  },
): Promise<{ ok: true; data: ChatFolderDto } | { ok: false; code: 'INTERNAL_ERROR' | 'FORBIDDEN'; message: string }> {
  const existing = await listChatFolders(supabase, userId);
  const nextOrder = existing.ok ? existing.data.length : 0;

  const insertRes = await supabase
    .from('chat_folders')
    .insert({
      user_id: userId,
      title: input.title.trim(),
      icon: input.icon?.trim() || 'folder',
      sort_order: nextOrder,
      include_types: input.includeTypes ?? [],
    })
    .select('id, user_id, title, icon, sort_order, include_types')
    .single();

  if (insertRes.error || !insertRes.data) {
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      message:
        insertRes.error?.code === '42P01'
          ? 'Chat folders require migration 0010.'
          : 'Could not create chat folder.',
    };
  }

  const folder = insertRes.data as FolderRow;
  const uniqueConvIds = Array.from(new Set(input.conversationIds ?? []));
  if (uniqueConvIds.length > 0) {
    await supabase.from('chat_folder_items').insert(
      uniqueConvIds.map((convId) => ({
        folder_id: folder.id,
        conversation_id: convId,
      })),
    );
  }

  return {
    ok: true,
    data: {
      id: folder.id,
      title: folder.title,
      icon: folder.icon,
      sortOrder: folder.sort_order,
      includeTypes: folder.include_types ?? [],
      conversationIds: uniqueConvIds,
    },
  };
}

export async function updateChatFolder(
  supabase: SupabaseClient,
  userId: string,
  folderId: string,
  patch: {
    title?: string;
    icon?: string;
    sortOrder?: number;
    includeTypes?: ConversationType[];
    conversationIds?: string[];
  },
): Promise<{ ok: true; data: ChatFolderDto } | { ok: false; code: 'NOT_FOUND' | 'INTERNAL_ERROR'; message: string }> {
  const updateBody: Record<string, unknown> = {};
  if (patch.title !== undefined) updateBody.title = patch.title.trim();
  if (patch.icon !== undefined) updateBody.icon = patch.icon.trim() || 'folder';
  if (patch.sortOrder !== undefined) updateBody.sort_order = patch.sortOrder;
  if (patch.includeTypes !== undefined) updateBody.include_types = patch.includeTypes;

  let folder: FolderRow | null = null;

  if (Object.keys(updateBody).length > 0) {
    const res = await supabase
      .from('chat_folders')
      .update(updateBody)
      .eq('id', folderId)
      .eq('user_id', userId)
      .select('id, user_id, title, icon, sort_order, include_types')
      .maybeSingle();

    if (res.error) {
      return { ok: false, code: 'INTERNAL_ERROR', message: 'Could not update chat folder.' };
    }
    if (!res.data) {
      return { ok: false, code: 'NOT_FOUND', message: 'Folder not found.' };
    }
    folder = res.data as FolderRow;
  } else {
    const res = await supabase
      .from('chat_folders')
      .select('id, user_id, title, icon, sort_order, include_types')
      .eq('id', folderId)
      .eq('user_id', userId)
      .maybeSingle();

    if (res.error || !res.data) {
      return { ok: false, code: 'NOT_FOUND', message: 'Folder not found.' };
    }
    folder = res.data as FolderRow;
  }

  let finalConvIds: string[] = [];
  if (patch.conversationIds !== undefined) {
    await supabase.from('chat_folder_items').delete().eq('folder_id', folderId);
    finalConvIds = Array.from(new Set(patch.conversationIds));
    if (finalConvIds.length > 0) {
      await supabase.from('chat_folder_items').insert(
        finalConvIds.map((convId) => ({
          folder_id: folderId,
          conversation_id: convId,
        })),
      );
    }
  } else {
    const itemsRes = await supabase
      .from('chat_folder_items')
      .select('conversation_id')
      .eq('folder_id', folderId);
    finalConvIds = ((itemsRes.data ?? []) as Array<{ conversation_id: string }>).map(
      (i) => i.conversation_id,
    );
  }

  return {
    ok: true,
    data: {
      id: folder.id,
      title: folder.title,
      icon: folder.icon,
      sortOrder: folder.sort_order,
      includeTypes: folder.include_types ?? [],
      conversationIds: finalConvIds,
    },
  };
}

export async function deleteChatFolder(
  supabase: SupabaseClient,
  userId: string,
  folderId: string,
): Promise<{ ok: true; data: { deleted: true } } | { ok: false; code: 'INTERNAL_ERROR'; message: string }> {
  const { error } = await supabase
    .from('chat_folders')
    .delete()
    .eq('id', folderId)
    .eq('user_id', userId);

  if (error) {
    return { ok: false, code: 'INTERNAL_ERROR', message: 'Could not delete chat folder.' };
  }
  return { ok: true, data: { deleted: true } };
}

export async function reorderChatFolders(
  supabase: SupabaseClient,
  userId: string,
  folderIds: string[],
): Promise<{ ok: true; data: ChatFolderDto[] } | { ok: false; code: 'INTERNAL_ERROR'; message: string }> {
  for (let i = 0; i < folderIds.length; i += 1) {
    await supabase
      .from('chat_folders')
      .update({ sort_order: i })
      .eq('id', folderIds[i])
      .eq('user_id', userId);
  }
  return listChatFolders(supabase, userId);
}
