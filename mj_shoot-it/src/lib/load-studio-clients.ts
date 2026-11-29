import { type ClientRecord, listClients } from "./api";

/** Publish a roster only after every reported page has loaded successfully. */
export async function loadStudioClients(): Promise<ClientRecord[]> {
  const clients = new Map<string, ClientRecord>();
  for (let page = 1; ; page += 1) {
    const response = await listClients(page, 100);
    const previousCount = clients.size;
    for (const client of response.items) clients.set(client.clientId, client);
    if (clients.size >= response.total) return [...clients.values()];
    // Fail closed if the collection changes or the API repeats/omits a page.
    // A partial roster could incorrectly encourage creating an existing client.
    if (clients.size === previousCount) {
      throw new Error(
        "The client list changed while loading. Try again to load the complete list.",
      );
    }
  }
}
