// Runs _inbox.mjs on Vercel, with a private Blob store holding the encrypted text.
import { del, get, list, put } from "@vercel/blob";
import { handle } from "./_inbox.mjs";

const path = (id) => `inbox/${id}`;
const all = async () => (await list({ prefix: "inbox/", limit: 1000 })).blobs.map((b) => b.pathname.slice(6));
const store = {
  list: all,
  count: async () => (await all()).length,
  has: async (id) => (await list({ prefix: path(id), limit: 1 })).blobs.length > 0,
  put: (id, text) => put(path(id), text, { access: "private", allowOverwrite: true, contentType: "text/plain" }),
  async get(id) {
    const found = await get(path(id), { access: "private", useCache: false });
    return found?.stream ? new Response(found.stream).text() : null;
  },
  remove: (id) => del(path(id)),
};
const env = () => ({ origin: process.env.INBOX_ORIGIN, keyId: process.env.INBOX_KEY_ID, secret: process.env.INBOX_SECRET });
const run = (request) => handle(request, store, env());
export { run as GET, run as POST, run as DELETE };
