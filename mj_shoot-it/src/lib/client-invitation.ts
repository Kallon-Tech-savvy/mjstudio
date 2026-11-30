/** Read the opaque invitation only; a gallery ID never grants client access. */
export function clientInvitationSecret(input: string): string {
  let value = input.trim();
  if (value.includes("://")) {
    let link: URL;
    try {
      link = new URL(value);
    } catch {
      throw new Error(
        "Paste the complete private gallery invitation or its access key.",
      );
    }
    if (
      !["https:", "http:"].includes(link.protocol) ||
      link.username ||
      link.password ||
      !/^\/client\/access\/?$/.test(link.pathname)
    ) {
      throw new Error(
        "Use the private gallery invitation from your photographer.",
      );
    }
    value = new URLSearchParams(link.hash.slice(1)).get("secret") ?? "";
  }
  if (/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)) {
    throw new Error(
      "A gallery ID is not an access key. Ask your photographer for the private invitation link and its matching PIN.",
    );
  }
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(value)) {
    throw new Error(
      "The private access key is missing or incomplete. Reopen the original invitation or paste the full private gallery link.",
    );
  }
  return value;
}
