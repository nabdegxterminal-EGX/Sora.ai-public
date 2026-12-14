import { deleteChat, type D1Db } from './db.ts';

/**
 * Deleting a conversation, answered honestly. The delete itself is already scoped to the account in
 * the statement (chat_messages and chats are both filtered by user_id), so a conversation that is not
 * this account's cannot be touched. What was missing is the answer: the route used to reply ok whether
 * or not anything was removed, which made "not yours" and "already gone" look like a success. It now
 * says 404 when nothing was deleted, so the clients can keep the conversation on screen instead of
 * removing something that still exists on the server.
 */
export async function deleteChatResponse(db: D1Db, uid: string, chatId: string): Promise<Response> {
  const id = String(chatId || '').trim().slice(0, 120);
  if (!id) {
    return new Response(JSON.stringify({ error: 'A conversation id is required.', code: 'BAD_ID' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  const deleted = await deleteChat(db, uid, id);
  if (deleted < 1) {
    return new Response(
      JSON.stringify({ error: 'That conversation is not yours, or it is already gone.', code: 'NOT_FOUND' }),
      { status: 404, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } },
    );
  }
  return new Response(JSON.stringify({ ok: true, deleted }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
