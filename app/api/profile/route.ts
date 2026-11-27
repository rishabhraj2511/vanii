import { env } from "cloudflare:workers";
import { publicProfile, sessionUser } from "../../../lib/vanii-session";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  return Response.json(publicProfile(await sessionUser(env.DB!, req)), {
    headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
  });
}
