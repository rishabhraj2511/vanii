import {
  getChatGPTUser,
  chatGPTSignInPath,
  chatGPTSignOutPath,
} from "../../chatgpt-auth";
export const dynamic = "force-dynamic";
export async function GET() {
  const user = await getChatGPTUser();
  return Response.json(
    {
      displayName: user?.displayName ?? "",
      signedIn: !!user,
      accountLink: user ? chatGPTSignOutPath("/") : chatGPTSignInPath("/"),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
