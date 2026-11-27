export const pagesOrigin = "https://rishabhraj2511.github.io";
export const meetingService = "https://vanii-meeting-studio.wholescone16.chatgpt.site";

export function fromPages(req: Request) {
  return req.headers.get("Origin") === pagesOrigin;
}
