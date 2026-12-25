import { handleShop } from "../../../../src/core/shop.ts";
import { database, demoEnabled } from "../../../../src/server/context.ts";
import { fail, HttpError } from "../../../../src/server/http.ts";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!demoEnabled() || !/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, "There is nothing here.");
    return await handleShop(database(), id, request);
  } catch (error) {
    return fail(error);
  }
}
