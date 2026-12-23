/** Pages a customer may be sent back to after signing in (/account?next=…): the floorplan (with the chosen booth) and the
 * exhibitors page. Anything else, including other websites, is refused. */
export function safeNextPage(next: string | null | undefined) {
  return next && /^\/(?:floorplan(?:\?(?:(?:floor|booth)=[0-9a-f-]{36}&?){1,2})?|(?:zh\/)?exhibitors\/(?:#booth-contact)?)$/.test(next) ? next : null;
}
export const signInUrl = (next: string, signup = false) => "/account?" + (signup ? "signup=1&" : "") + "next=" + encodeURIComponent(next);
